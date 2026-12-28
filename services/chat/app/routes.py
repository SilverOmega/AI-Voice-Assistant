"""HTTP routes for the chat service."""

import asyncio
import json
import logging
import re
import time
from collections.abc import AsyncIterator
from contextlib import aclosing
from pathlib import PurePosixPath
from urllib.parse import quote

import httpx

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse

from .agents import SPECIALISTS, Toolbox, available_agents, available_tools
from .automation import (
    ActionInvalid,
    Automation,
    CredentialsRejected,
    clean_draft,
    event_ics,
    validate_payload,
)
from .chat_service import ChatEvent, ChatService, SessionBusy, SessionNotFound
from .documents import MAX_FILE_BYTES, DocumentError, extract, fetch_link
from .auth import is_remote
from .llm import LLMError
from .llm.anthropic_provider import AnthropicProvider
from .llm.claude_cli import ClaudeCliProvider
from .notifications import NotificationCenter, shown_ip, visitor
from .notifier import Notifier
from .rates import RatesService
from .schemas import (
    InterfaceTranslateOut,
    InterfaceTranslateRequest,
    ActionApprove,
    ActionDraftRequest,
    ActionOut,
    ActionStatus,
    AgentInfo,
    AgentsOut,
    AutomationInfo,
    ChannelPrefs,
    ChatRequest,
    ChatResponse,
    ConfigOut,
    EventOut,
    FileImport,
    FileOut,
    FileRef,
    MAX_IMAGES_PER_MESSAGE,
    DeviceHello,
    HealthOut,
    NotificationCategory,
    NotificationList,
    NotificationRead,
    NotificationReport,
    NotificationSettings,
    NotifyTestOut,
    ProviderKey,
    RatesOut,
    RuntimeConfigUpdate,
    SessionCreate,
    SessionDetail,
    SessionOut,
    SessionUpdate,
    TranslateOut,
    TranslateRequest,
)

router = APIRouter()
log = logging.getLogger(__name__)

HEALTH_CACHE_SECONDS = 15.0


def _svc(request: Request) -> ChatService:
    return request.app.state.chat


def _automation(request: Request) -> Automation:
    return request.app.state.automation


def _notifier(request: Request) -> Notifier:
    return request.app.state.notifier


def _notifications(request: Request) -> NotificationCenter:
    return request.app.state.notifications


async def _provider_status(request: Request, force: bool = False) -> tuple[bool, str]:
    """Provider checks hit the network, so cache them briefly."""
    svc = _svc(request)
    key = (svc.runtime.provider, svc.resolved_model())
    cache = request.app.state.health_cache
    hit = cache.get(key)
    if hit and not force and time.monotonic() - hit[0] < HEALTH_CACHE_SECONDS:
        return hit[1]
    result = await svc.registry.get(svc.runtime.provider).check(svc.resolved_model())
    cache[key] = (time.monotonic(), result)
    return result


# ---- health & config ----------------------------------------------------------


@router.get("/health", response_model=HealthOut)
async def health(request: Request) -> HealthOut:
    svc = _svc(request)
    ok, detail = await _provider_status(request)
    return HealthOut(
        status="ok" if ok else "degraded",
        provider=svc.runtime.provider,
        model=svc.resolved_model(),
        provider_ok=ok,
        detail=detail,
    )


async def _config_out(request: Request) -> ConfigOut:
    svc = _svc(request)
    _, detail = await _provider_status(request)
    return ConfigOut(
        **svc.runtime.model_dump(exclude={"model"}),
        model=svc.resolved_model(),
        available_providers=svc.registry.names,
        provider_status={svc.runtime.provider: detail},
        web_search=svc.search.name if svc.search else "",
        agent_mode=svc.settings.agent_mode,
    )


@router.get("/api/config", response_model=ConfigOut)
async def get_config(request: Request) -> ConfigOut:
    return await _config_out(request)


@router.patch("/api/config", response_model=ConfigOut)
async def update_config(body: RuntimeConfigUpdate, request: Request) -> ConfigOut:
    svc = _svc(request)
    changes = body.model_dump(exclude_unset=True)
    if changes.get("provider") == "anthropic":
        claude = svc.registry.get("anthropic")
        if isinstance(claude, AnthropicProvider) and claude.key_source is None:
            # Switching would leave every chat without an answer.
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Claude needs an API key first. Add it from the model menu next to the microphone.",
            )
    if changes.get("provider") == "claude_cli" and svc.runtime.provider != "claude_cli":
        bridge = svc.registry.get("claude_cli")
        ok, detail = await bridge.check(changes.get("model") or bridge.default_model)
        if not ok:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Claude (subscription) isn't ready: {detail}.")
    if "provider" in changes and changes["provider"] != svc.runtime.provider and "model" not in changes:
        changes["model"] = ""  # switching provider without a model -> use its default
    previous = (svc.runtime.provider, svc.resolved_model())
    svc.runtime = svc.runtime.model_copy(update=changes)
    if (svc.runtime.provider, svc.resolved_model()) != previous:
        svc.start_warm_up()
    return await _config_out(request)


@router.get("/api/models")
async def list_models(request: Request, provider: str | None = None) -> dict:
    """Models a provider can serve, the active one by default (Ollama lists pulled models)."""
    svc = _svc(request)
    if provider is not None and provider not in svc.registry.names:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Unknown provider '{provider}'")
    provider = svc.registry.get(provider or svc.runtime.provider)
    models: list[str] = []
    if hasattr(provider, "list_models"):
        try:
            models = await provider.list_models()
        except Exception:
            models = []
    out = {"provider": provider.name, "default": provider.default_model, "models": models}
    if isinstance(provider, AnthropicProvider):
        # The key itself never leaves the server.
        out["key_source"] = provider.key_source  # "env", "app" or None
        out["can_add_key"] = not is_remote(request)
    if isinstance(provider, ClaudeCliProvider):
        out["ready"], out["detail"] = await provider.check(provider.default_model)
    return out


# ---- provider keys --------------------------------------------------------------

ANTHROPIC_KEY_PREF = "anthropic_api_key"


def _claude(request: Request) -> AnthropicProvider:
    try:
        provider = _svc(request).registry.get("anthropic")
    except LLMError:
        provider = None
    if not isinstance(provider, AnthropicProvider):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claude isn't available here")
    if is_remote(request):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "For safety, add or remove the Claude key on the computer running the assistant."
        )
    return provider


@router.put("/api/providers/anthropic/key")
async def set_claude_key(body: ProviderKey, request: Request) -> dict:
    """Store a Claude API key added in the app, after Anthropic accepts it."""
    claude = _claude(request)
    key = body.api_key.strip()
    ok, detail = await claude.check_key(key)
    if not ok:
        raise HTTPException(422, detail)
    await _svc(request).repo.set_preference(ANTHROPIC_KEY_PREF, key)
    await claude.set_app_key(key)
    request.app.state.health_cache.clear()
    log.info("Claude API key added in the app")
    return {"key_source": claude.key_source, "detail": detail}


@router.delete("/api/providers/anthropic/key")
async def remove_claude_key(request: Request) -> dict:
    claude = _claude(request)
    if _svc(request).runtime.provider == "anthropic" and claude.key_source == "app":
        raise HTTPException(status.HTTP_409_CONFLICT, "Switch to another model before removing the Claude key.")
    await _svc(request).repo.set_preference(ANTHROPIC_KEY_PREF, None)
    await claude.set_app_key(None)
    request.app.state.health_cache.clear()
    return {"key_source": claude.key_source}


# ---- sessions -----------------------------------------------------------------


@router.get("/api/sessions", response_model=list[SessionOut])
async def list_sessions(request: Request) -> list[SessionOut]:
    return await _svc(request).repo.list_sessions()


@router.post("/api/sessions", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
async def create_session(body: SessionCreate, request: Request) -> SessionOut:
    return await _svc(request).repo.create_session(body.title)


@router.get("/api/sessions/{session_id}", response_model=SessionDetail)
async def get_session(session_id: str, request: Request) -> SessionDetail:
    detail = await _svc(request).repo.get_session_detail(session_id)
    if detail is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    return detail


@router.patch("/api/sessions/{session_id}", response_model=SessionOut)
async def rename_session(session_id: str, body: SessionUpdate, request: Request) -> SessionOut:
    session = await _svc(request).repo.rename_session(session_id, body.title)
    if session is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    return session


@router.delete("/api/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_session(session_id: str, request: Request) -> Response:
    if not await _svc(request).repo.delete_session(session_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---- chat ---------------------------------------------------------------------


async def _attached_files(request: Request, body: ChatRequest) -> list[FileRef]:
    files = await _svc(request).repo.unsent_files(body.files)
    if files is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "A document wasn't found or was already sent. Attach it again."
        )
    return files


async def _start_turn(request: Request, session_id: str, body: ChatRequest):
    images = [img.to_image_data() for img in body.images]
    files = await _attached_files(request, body)
    try:
        return await _svc(request).stream_reply(
            session_id, body.content, body.source, images, files, body.language, body.search,
            body.agents, body.now,
        )
    except SessionNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found") from None
    except SessionBusy:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A reply is already being generated for this session"
        ) from None


async def _sse(events: AsyncIterator[ChatEvent]) -> AsyncIterator[str]:
    async with aclosing(events):
        async for event in events:
            yield f"event: {event.event}\ndata: {json.dumps(event.data)}\n\n"


class ClosingStreamingResponse(StreamingResponse):
    """Closes the body generator as soon as the response ends, including on client disconnect.

    Otherwise a generator suspended at `yield` is only finalized by the garbage collector,
    keeping the session lock held and the model generating for nobody.
    """

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await self.body_iterator.aclose()


@router.post("/api/sessions/{session_id}/messages/stream")
async def stream_message(session_id: str, body: ChatRequest, request: Request) -> StreamingResponse:
    """Send a message and stream the reply as Server-Sent Events.

    Events: `start` {user_message, provider, model}, `token` {text}, `done` {message}, `error` {message}.
    With `search`: `searching` {query}, then `web` {query, links, related, error?} before the tokens.
    With `agents`: `plan` {steps}, `agent` {step, status, ...}, `tool` {step, index, tool, status, ...},
    `action` {action} for each draft, and `searching`/`web` for the helpers' searches, before the tokens.
    """
    events = await _start_turn(request, session_id, body)
    return ClosingStreamingResponse(
        _sse(events),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/api/sessions/{session_id}/messages", response_model=ChatResponse)
async def send_message(session_id: str, body: ChatRequest, request: Request) -> ChatResponse:
    images = [img.to_image_data() for img in body.images]
    files = await _attached_files(request, body)
    try:
        result = await _svc(request).reply(
            session_id, body.content, body.source, images, files, body.language, body.search,
            body.agents, body.now,
        )
    except SessionNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found") from None
    except SessionBusy:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A reply is already being generated for this session"
        ) from None
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return ChatResponse(**result)


@router.post("/api/translate", response_model=TranslateOut)
async def translate_text(body: TranslateRequest, request: Request) -> TranslateOut:
    """Translate chat text (a message or a selected part of one) into any language.

    Done by the active model and not saved to any conversation.
    """
    work = asyncio.create_task(_svc(request).translate(body.text.strip(), body.target))
    watch = asyncio.create_task(_until_disconnected(request))
    try:
        await asyncio.wait({work, watch}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        watch.cancel()
        if not work.done():
            # The reader closed the translation or left: stop the model instead of finishing it.
            work.cancel()
            await asyncio.gather(work, return_exceptions=True)
    if work.cancelled():
        return Response(status_code=499)  # nobody is waiting for it
    try:
        translation = work.result()
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return TranslateOut(translation=translation, target=body.target)


@router.post("/api/translate/interface", response_model=InterfaceTranslateOut)
async def translate_interface(body: InterfaceTranslateRequest, request: Request) -> InterfaceTranslateOut:
    """The app's own buttons and messages in a language it has no built-in translation for."""
    try:
        translations = await _svc(request).translate_interface([t.strip() for t in body.texts], body.target)
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return InterfaceTranslateOut(translations=translations, target=body.target)


async def _until_disconnected(request: Request, every: float = 0.5) -> None:
    while not await request.is_disconnected():
        await asyncio.sleep(every)


@router.get("/api/images/{image_id}")
async def get_image(image_id: str, request: Request) -> Response:
    image = await _svc(request).repo.get_image(image_id)
    if image is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not found")
    # Image ids are random and never reused, so the bytes behind a URL never change.
    return Response(
        image.data,
        media_type=image.media_type,
        headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ---- documents -----------------------------------------------------------------
# Uploaded (or fetched from a link) and read first; a message then refers to them by id.


async def _store_document(request: Request, name: str, data: bytes) -> FileOut:
    name = PurePosixPath(name.replace("\\", "/")).name.strip()[:200] or "document"
    try:
        # PDF and spreadsheet parsing is CPU work: keep it off the event loop.
        doc = await asyncio.to_thread(extract, name, data)
    except DocumentError as exc:
        raise HTTPException(422, str(exc)) from None
    return await _svc(request).repo.add_file(name, doc.media_type, data, doc.text, doc.pages)


@router.post("/api/files", response_model=FileOut, status_code=status.HTTP_201_CREATED)
async def upload_file(request: Request, name: str) -> FileOut:
    """Upload a document: the request body is the file itself, `name` its file name."""
    chunks, total = [], 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_FILE_BYTES:
            raise HTTPException(
                413,
                f"{name} is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    return await _store_document(request, name, b"".join(chunks))


@router.post("/api/files/import", response_model=FileOut, status_code=status.HTTP_201_CREATED)
async def import_file(body: FileImport, request: Request) -> FileOut:
    """Fetch a document from a link: Google Drive/Docs, OneDrive, Dropbox or any public URL."""
    timeout = httpx.Timeout(30.0, connect=10.0)
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LocalAssistant/1.0)"}
    async with httpx.AsyncClient(timeout=timeout, headers=headers) as client:
        try:
            name, data = await fetch_link(body.url, client)
        except DocumentError as exc:
            raise HTTPException(422, str(exc)) from None
    return await _store_document(request, name, data)


@router.get("/api/files/{file_id}")
async def download_file(file_id: str, request: Request) -> Response:
    found = await _svc(request).repo.get_file(file_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    name, media_type, data = found
    return Response(
        data,
        media_type=media_type,
        headers={
            # Always a download, never rendered here: an attached HTML file can't run as this app.
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
            "Cache-Control": "private, max-age=31536000, immutable",
        },
    )


@router.delete("/api/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(file_id: str, request: Request) -> Response:
    """Remove a document that was uploaded but not sent."""
    if not await _svc(request).repo.delete_unsent_file(file_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found or already sent")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---- task automation ----------------------------------------------------------
# The model only drafts. An action runs when, and only when, the user approves it.


@router.get("/api/automation", response_model=AutomationInfo)
async def automation_info(request: Request) -> AutomationInfo:
    auto = _automation(request)
    return AutomationInfo(
        email_delivery=auto.email_delivery,
        workflows=list(auto.settings.workflows),
        notify_channels=_notifier(request).channels,
        notify_remind_minutes=auto.settings.notify_remind_minutes,
        code_runs=auto.code_runs,
        project=auto.project,
    )


@router.get("/api/agents", response_model=AgentsOut)
async def list_agents(request: Request) -> AgentsOut:
    """The helpers and the tools each can use with what is set up here."""
    svc = _svc(request)
    box = Toolbox(svc, "", "")
    ready = {a.name for a in available_agents(box)}
    return AgentsOut(
        mode=svc.settings.agent_mode,
        agents=[
            AgentInfo(name=a.name, title=a.title, description=a.description, tools=available_tools(a, box))
            for a in SPECIALISTS
            if a.name in ready
        ],
    )


@router.post("/api/notify/test", response_model=NotifyTestOut)
async def test_notification(request: Request) -> NotifyTestOut:
    notifier = _notifier(request)
    if not notifier.channels:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Phone notifications aren't set up. Add NOTIFY_PHONE and the Twilio settings, "
            "or NTFY_TOPIC, to .env (see the README).",
        )
    errors = await notifier.send(
        "Test from your assistant", "Phone notifications work. You'll get one when a task needs review."
    )
    return NotifyTestOut(channels=notifier.channels, errors=errors)


@router.post(
    "/api/sessions/{session_id}/actions",
    response_model=ActionOut,
    status_code=status.HTTP_201_CREATED,
)
async def draft_action(
    session_id: str, body: ActionDraftRequest, request: Request, background: BackgroundTasks
) -> ActionOut:
    auto = _automation(request)
    if body.kind == "workflow" and not auto.settings.workflows:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "No workflows are set up. Add WORKFLOWS to .env (see the README).",
        )
    if body.kind == "code" and not auto.code_runs:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Code can't be run here: no code sandbox is set up. Add SANDBOX_URL to .env (see the README).",
        )
    if body.kind == "file_edit":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Turn on Agents and ask the assistant to change a project file.",
        )
    if body.payload is not None:
        # A ready draft, such as a code block's code: stored for review, the model isn't asked.
        svc = _svc(request)
        if await svc.repo.get_session(session_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
        payload = clean_draft(body.kind, body.payload)
        action = await svc.repo.add_action(session_id, body.kind, body.instruction.strip(), payload)
        background.add_task(_notifications(request).review_needed, action)
        return action
    try:
        action = await _svc(request).draft_action(
            session_id, body.kind, body.instruction.strip(), body.now
        )
    except SessionNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found") from None
    except SessionBusy:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Wait for the current reply to finish first"
        ) from None
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    # After the response, so a slow SMS gateway never delays the review card.
    background.add_task(_notifications(request).review_needed, action)
    return action


@router.get("/api/actions", response_model=list[ActionOut])
async def list_actions(request: Request, status: ActionStatus | None = None) -> list[ActionOut]:
    return await _svc(request).repo.list_actions(status=status)


async def _pending_action(request: Request, action_id: str) -> ActionOut:
    action = await _svc(request).repo.get_action(action_id)
    if action is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Action not found")
    if action.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"This action is already {action.status}")
    return action


@router.post("/api/actions/{action_id}/approve", response_model=ActionOut)
async def approve_action(action_id: str, body: ActionApprove, request: Request) -> ActionOut:
    repo, auto = _svc(request).repo, _automation(request)
    action = await _pending_action(request, action_id)
    try:
        payload = validate_payload(action.kind, body.payload, auto.settings.workflows)
    except ActionInvalid as exc:
        raise HTTPException(422, str(exc)) from None
    # Claim it atomically: a second approve (double click, two tabs) gets 409, not a resend.
    if not await repo.set_action_status(action_id, "running", expect="pending"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This action is already being handled")
    notes = _notifications(request)
    label = action.kind.capitalize()
    try:
        result = await auto.execute(action, payload)
    except ActionInvalid as exc:
        if isinstance(exc, CredentialsRejected):
            await notes.emit("credentials", "Mail login rejected", str(exc), level="error", session_id=action.session_id)
        else:
            await notes.emit("task", f"{label} failed", str(exc), level="error", session_id=action.session_id, dedupe=False)
        return await repo.finish_action(action_id, payload, error=str(exc))
    except Exception:
        log.exception("action %s failed", action_id)
        error = "Unexpected error while running this action."
        await notes.emit("task", f"{label} failed", error, level="error", session_id=action.session_id, dedupe=False)
        return await repo.finish_action(action_id, payload, error=error)
    log.info("action %s (%s) approved and done", action_id, action.kind)
    await notes.emit("task", f"{label} done", result["message"], session_id=action.session_id, dedupe=False)
    return await repo.finish_action(action_id, payload, result=result)


@router.post("/api/actions/{action_id}/reject", response_model=ActionOut)
async def reject_action(action_id: str, request: Request) -> ActionOut:
    repo = _svc(request).repo
    await _pending_action(request, action_id)
    if not await repo.set_action_status(action_id, "rejected", expect="pending"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This action is already being handled")
    action = await repo.get_action(action_id)
    assert action is not None
    return action


@router.get("/api/events", response_model=list[EventOut])
async def list_events(request: Request, since: str | None = None) -> list[EventOut]:
    """Scheduled events, by start time. `since` (local YYYY-MM-DDTHH:MM) skips ended ones."""
    return await _svc(request).repo.list_events(since)


@router.delete("/api/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(event_id: str, request: Request) -> Response:
    if not await _svc(request).repo.delete_event(event_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/api/rates", response_model=RatesOut)
async def get_rates(request: Request, refresh: bool = False) -> RatesOut:
    """Exchange rates against VND and gold prices. `refresh` asks the sources again now."""
    rates: RatesService = request.app.state.rates
    return await rates.get(refresh=refresh)


def _attachment(title: str, ext: str) -> str:
    name = re.sub(r"[^A-Za-z0-9 _-]+", "", title).strip()[:60] or "download"
    return f'attachment; filename="{name}.{ext}"'


@router.get("/api/events/{event_id}/ics")
async def event_calendar_file(event_id: str, request: Request) -> Response:
    event = await _svc(request).repo.get_event(event_id)
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return Response(
        event_ics(event.model_dump()),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": _attachment(event.title, "ics")},
    )


@router.get("/api/documents/{doc_id}/download")
async def download_document(doc_id: str, request: Request) -> Response:
    doc = await _svc(request).repo.get_document(doc_id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    title, content = doc
    return Response(
        content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": _attachment(title, "md")},
    )


# ---- notifications --------------------------------------------------------------
# Stored for the bell list, streamed to open browsers, and sent to the phone per category.


@router.get("/api/notifications", response_model=NotificationList)
async def list_notifications(request: Request, limit: int = 50) -> NotificationList:
    items, unread = await _svc(request).repo.list_notifications(max(1, min(limit, 200)))
    return NotificationList(items=items, unread=unread)


@router.get("/api/notifications/stream")
async def notification_stream(request: Request) -> StreamingResponse:
    """New notifications as Server-Sent Events: `notification` {...NotificationOut, popup}."""
    center = _notifications(request)
    queue = center.subscribe()

    async def events() -> AsyncIterator[str]:
        try:
            yield ": connected\n\n"
            while True:
                try:
                    note, popup = await asyncio.wait_for(queue.get(), timeout=25)
                except TimeoutError:
                    yield ": keep-alive\n\n"  # proxies close idle connections
                    continue
                data = {**note.model_dump(mode="json"), "popup": popup}
                yield f"event: notification\ndata: {json.dumps(data)}\n\n"
        finally:
            center.unsubscribe(queue)

    return ClosingStreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/api/notifications/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_notifications_read(body: NotificationRead, request: Request) -> Response:
    await _svc(request).repo.mark_notifications_read(body.ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/api/notifications", status_code=status.HTTP_204_NO_CONTENT)
async def clear_notifications(request: Request) -> Response:
    await _svc(request).repo.clear_notifications()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/api/notifications/settings", response_model=NotificationSettings)
async def notification_settings(request: Request) -> NotificationSettings:
    return await _notifications(request).settings()


@router.put("/api/notifications/settings", response_model=NotificationSettings)
async def update_notification_settings(
    body: dict[NotificationCategory, ChannelPrefs], request: Request
) -> NotificationSettings:
    center = _notifications(request)
    await center.set_prefs(body)
    return await center.settings()


@router.post("/api/notifications/report", status_code=status.HTTP_202_ACCEPTED)
async def report_notification(body: NotificationReport, request: Request) -> dict:
    """Events only the browser sees, such as picking too many photos."""
    note = await _notifications(request).emit(
        "photo_limit",
        "Photo limit reached",
        f"A message can carry up to {MAX_IMAGES_PER_MESSAGE} pictures, and you tried to add "
        f"{body.count}. The extra ones were left out; send them in another message.",
        level="warning",
        dedupe=False,
    )
    return {"id": note.id if note else None}


@router.post("/api/devices/hello")
async def device_hello(body: DeviceHello, request: Request) -> dict:
    """Called when the app opens. The first visit from a browser or phone is a new sign-in."""
    label, ip = visitor(request)
    new = await _svc(request).repo.touch_device(body.device_id, label, ip)
    if new:
        await _notifications(request).emit(
            "sign_in",
            "New device opened your assistant",
            f"{label}{shown_ip(ip)}. If this wasn't you, someone on your network can reach the assistant.",
            level="warning",
        )
    return {"new": new}

