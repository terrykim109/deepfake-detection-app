import asyncio
import os

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from analysis_limits import (
    check_can_start,
    get_usage,
    mark_analysis_finished,
    mark_analysis_started,
)
from auth_dependency import get_current_user
from analysis_tracking import (
    HISTORY_NAME_MAX_LENGTH,
    assign_history_name,
    complete_analysis_request,
    create_analysis_request,
    get_deleted_history_ids,
    get_user_analysis_history,
    get_user_analysis_records,
    hide_user_analysis_from_history,
    rename_user_analysis,
    summarize_user_analyses,
)
from config import PUBLIC_BASE_URL
from detection import DetectionError, get_detector
from forensics import run_forensics, summarize_forensics
from helpers import generate_id, log_event, now_iso
from lens_hosting import publish_for_scrappa
from reverse_search import better_search_result, reverse_image_search, search_by_serpapi_url
from temp_images import (
    delete_temp_image,
    get_temp_meta,
    store_temp_image,
    update_temp_meta,
)
from upload_validation import validate_image_upload

router = APIRouter(tags=["analysis"])

_VALID_OUTCOMES = {"success", "failure", "cancelled"}


def _public_base(request: Request) -> str:
    explicit = (PUBLIC_BASE_URL or "").strip().rstrip("/")
    if explicit:
        return explicit
    vercel = (os.getenv("VERCEL_URL") or "").strip().rstrip("/")
    if vercel:
        if vercel.startswith("http://") or vercel.startswith("https://"):
            return vercel
        return f"https://{vercel}"
    return str(request.base_url).rstrip("/")


@router.get("/analysis/usage")
async def analysis_usage(user: dict = Depends(get_current_user)):
    return get_usage(user["uid"])


@router.get("/analysis/dashboard")
async def analysis_dashboard(
    limit: int = Query(5, ge=1, le=20),
    user: dict = Depends(get_current_user),
):
    """Return ownership-scoped statistics and recent analyses for the signed-in user."""
    uid = user["uid"]
    try:
        records = get_user_analysis_records(uid)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not load your dashboard right now. Please try again.",
        ) from exc
    return summarize_user_analyses(
        records, recent_limit=limit, include_forensics_summary=False
    )


@router.get("/analysis/history")
async def analysis_history(user: dict = Depends(get_current_user)):
    """Return all completed history records belonging to the signed-in user."""
    try:
        return get_user_analysis_history(user["uid"])
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not load your history right now. Please try again.",
        ) from exc


@router.get("/analysis/history/deleted")
async def deleted_analysis_history(user: dict = Depends(get_current_user)):
    """Return ids the signed-in user deleted, so stale browser copies can be removed."""
    try:
        return {"ids": get_deleted_history_ids(user["uid"])}
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not load your history right now. Please try again.",
        ) from exc


class HistoryRename(BaseModel):
    name: str


@router.patch("/analysis/history/{analysis_id}")
async def rename_analysis_history_item(
    analysis_id: str,
    body: HistoryRename,
    user: dict = Depends(get_current_user),
):
    """Save an owned result under a custom name, suffixed "(n)" if already used."""
    name = body.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a name for this result.",
        )
    if len(name) > HISTORY_NAME_MAX_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Names can be at most {HISTORY_NAME_MAX_LENGTH} characters.",
        )
    if any(not ch.isprintable() for ch in name):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Names can't contain line breaks or control characters.",
        )

    try:
        final_name = rename_user_analysis(user["uid"], analysis_id, name)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not save this name right now. Please try again.",
        ) from exc
    if final_name is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This result is not in your history.",
        )
    return {"id": analysis_id, "fileName": final_name}


@router.delete("/analysis/history/{analysis_id}")
async def delete_analysis_history_item(
    analysis_id: str,
    user: dict = Depends(get_current_user),
):
    """Hide an owned result from history while retaining analytics records."""
    try:
        hide_user_analysis_from_history(user["uid"], analysis_id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not update your history right now. Please try again.",
        ) from exc
    return {"ok": True}


@router.post("/analysis/validate")
async def validate_upload(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    """Validate one image + quota without storing or running the model."""
    uid = user["uid"]
    data = await file.read()
    message = validate_image_upload(
        filename=file.filename,
        content_type=file.content_type,
        size=len(data),
        data=data,
    )
    if message:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)

    limit_msg = check_can_start(uid)
    if limit_msg:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=limit_msg)

    return {
        "ok": True,
        "status": "validated",
        "filename": file.filename,
        "size": len(data),
        "content_type": file.content_type,
        "usage": get_usage(uid),
    }


@router.post("/analysis/run")
async def run_analysis(
    request: Request,
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    """
    DFD-02 end-to-end: validate → temp store → detect + reverse search + forensics
    in parallel → delete.

    Deepfake detection, Scrappa online search, and the forensics feature all run independently. If one fails,
    it does not block the other processes. The temporary image is deleted once all three parts finish.
    """
    uid = user["uid"]
    data = await file.read()
    filename = file.filename
    content_type = file.content_type

    message = validate_image_upload(
        filename=filename,
        content_type=content_type,
        size=len(data),
        data=data,
    )
    if message:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)

    limit_msg = check_can_start(uid)
    if limit_msg:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=limit_msg)

    image_id: str | None = None
    try:
        mark_analysis_started(uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc

    try:
        request_id = create_analysis_request(uid)
    except Exception as exc:
        mark_analysis_finished(uid)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analysis tracking is temporarily unavailable. Please try again.",
        ) from exc

    try:
        stored = store_temp_image(
            user_id=uid,
            filename=filename,
            content_type=content_type,
            data=data,
        )
        image_id = stored["image_id"]
        access_token = stored["access_token"]
        update_temp_meta(image_id, request_id=request_id)
    except Exception as exc:
        mark_analysis_finished(uid)
        complete_analysis_request(request_id, status="failure", error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "We could not prepare your image for analysis. "
                "Nothing was kept on our servers — please try uploading again in a moment."
            ),
        ) from exc

    detector = get_detector()

    def _detect():
        return detector.analyze(
            image_bytes=data,
            filename=filename,
            content_type=content_type,
        )

    async def _run_detection():
        try:
            result = await asyncio.to_thread(_detect)
            return {"ok": True, "detection": result, "error": None, "diagnostic": None}
        except DetectionError as exc:
            return {
                "ok": False,
                "detection": None,
                "error": exc.user_message,
                "diagnostic": exc.diagnostic,
            }
        except Exception as exc:
            return {
                "ok": False,
                "detection": None,
                "error": (
                    "The analysis service could not complete this request. "
                    "Please try uploading again."
                ),
                "diagnostic": f"{exc.__class__.__name__}: {exc}",
            }

    async def _run_online_search():
        # Upload endpoint first: no temp-host copy is made in the common case.
        # The hosted-URL search is only published/attempted as a fallback.
        upload_result = await reverse_image_search(
            "", image_bytes=data, content_type=content_type, filename=filename
        )
        if upload_result.get("status") == "ok":
            return upload_result
        cleanup_lens = None
        try:
            lens_url, cleanup_lens = await publish_for_scrappa(
                image_id=image_id,
                data=data,
                content_type=content_type,
                access_token=access_token,
                public_base_url=_public_base(request),
                filename=filename,
            )
            url_result = await reverse_image_search(lens_url)
            best = better_search_result(upload_result, url_result)
            if best.get("status") == "error":
                # Last resort: second provider (SerpApi) on the same hosted
                # URL. Skipped automatically when SERPAPI_API_KEY is unset.
                serp_result = await search_by_serpapi_url(lens_url)
                best = better_search_result(best, serp_result)
            return best
        except Exception as exc:
            from reverse_search import ONLINE_SEARCH_DISCLAIMER, USER_ERROR_UNAVAILABLE

            print(f"[analysis] online search prepare failed: {type(exc).__name__}")
            if upload_result.get("status") == "empty":
                return upload_result
            return {
                "status": "error",
                "total_count": 0,
                "exact_count": 0,
                "visual_count": 0,
                "related_count": 0,
                "results": [],
                "error": USER_ERROR_UNAVAILABLE,
                "disclaimer": ONLINE_SEARCH_DISCLAIMER,
            }
        finally:
            if cleanup_lens is not None:
                try:
                    cleanup_lens()
                except Exception:
                    pass

    async def _run_forensics():
        try:
            return await asyncio.to_thread(run_forensics, data, filename)
        except Exception:
            return None

    try:
        detection_out, online_search, forensics_out = await asyncio.gather(
            _run_detection(),
            _run_online_search(),
            _run_forensics(),
        )
    finally:
        deletion = delete_temp_image(image_id, reason="analysis_complete")

    usage = mark_analysis_finished(uid)
    result_id = generate_id("R")

    detection_ok = bool(detection_out.get("ok") and detection_out.get("detection"))
    search_ok = online_search.get("status") in {"ok", "empty"}
    forensics_ok = bool(forensics_out)

    # Persistable summaries: counts come from the already-normalized search
    # payload (total = exact + visual; related kept separate) and forensics
    # scalars are whitelisted by summarize_forensics() (no EXIF/heatmaps).
    reverse_search_summary = {
        "status": online_search.get("status"),
        "totalCount": online_search.get("total_count"),
        "exactCount": online_search.get("exact_count"),
        "visualCount": online_search.get("visual_count"),
        "relatedCount": online_search.get("related_count"),
    }
    forensics_summary = summarize_forensics(forensics_out, file_size=len(data))

    if not detection_ok and not search_ok and not forensics_ok:
        complete_analysis_request(
            request_id,
            status="failure",
            error=detection_out.get("error"),
            reverse_search_status=online_search.get("status"),
            forensics_status="ok" if forensics_ok else "failed",
            diagnostic_error=detection_out.get("diagnostic"),
            reverse_search_summary=reverse_search_summary,
            forensics_summary=forensics_summary,
        )
        try:
            log_event(
                "analysis_failed",
                detection_out.get("error") or "all pipelines failed",
                uid,
                {
                    "image_id": image_id,
                    "online_search": online_search.get("status"),
                    "forensics": "ok" if forensics_ok else "failed",
                },
            )
        except Exception:
            pass
        diagnostic = (
            detection_out.get("diagnostic")
            or detection_out.get("error")
            or "Analysis failed."
        )
        print(
            f"[analysis] detection failure for {request_id}: "
            + str(diagnostic)
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "detail": (
                    "We couldn't analyze this image right now. "
                    "Please try again in a moment."
                ),
                "detection_error": (
                    "We couldn't analyze this image right now. "
                    "Please try again in a moment."
                ),
                "diagnostic_error": detection_out.get("diagnostic"),
            },
        )

    result_payload = None
    detection_error = None
    if detection_ok:
        detection = detection_out["detection"]
        original_name = filename or "upload"
        try:
            history_name = assign_history_name(
                uid, original_name, exclude_request_id=request_id
            )
        except Exception:
            # Naming must never cost the user a finished analysis.
            history_name = original_name[:HISTORY_NAME_MAX_LENGTH]
        complete_analysis_request(
            request_id,
            status="success",
            confidence=detection.confidence,
            provider=detection.provider,
            reverse_search_status=online_search.get("status"),
            forensics_status="ok" if forensics_ok else "failed",
            result_id=result_id,
            file_name=history_name,
            original_file_name=original_name,
            verdict=detection.verdict,
            verdict_label=detection.verdict_label,
            summary=detection.summary,
            reverse_search_summary=reverse_search_summary,
            forensics_summary=forensics_summary,
        )
        result_payload = {
            "id": result_id,
            "verdict": detection.verdict,
            "verdict_label": detection.verdict_label,
            "confidence": detection.confidence,
            "summary": detection.summary,
            "file_name": history_name,
            "original_file_name": original_name,
            "created_at": now_iso(),
            "provider": detection.provider,
            "findings": getattr(detection, "findings", None) or [],
        }
        try:
            log_event(
                "analysis_success",
                f"Analysis {result_id} completed via {detection.provider}",
                uid,
                {
                    "image_id": image_id,
                    "verdict": detection.verdict,
                    "confidence": detection.confidence,
                    "online_search": online_search.get("status"),
                    "online_total": online_search.get("total_count"),
                    "forensics": "ok" if forensics_ok else "failed",
                },
            )
        except Exception:
            pass
    else:
        detection_error = (
            detection_out.get("error")
            or "Image analysis could not be completed."
        )
        complete_analysis_request(
            request_id,
            status="failure",
            error=detection_error,
            reverse_search_status=online_search.get("status"),
            forensics_status="ok" if forensics_ok else "failed",
            diagnostic_error=detection_out.get("diagnostic"),
            reverse_search_summary=reverse_search_summary,
            forensics_summary=forensics_summary,
        )
        try:
            log_event(
                "analysis_partial",
                detection_error,
                uid,
                {
                    "image_id": image_id,
                    "online_search": online_search.get("status"),
                    "forensics": "ok" if forensics_ok else "failed",
                },
            )
        except Exception:
            pass

    return {
        "ok": True,
        "status": "completed" if detection_ok else "partial",
        "result": result_payload,
        "detection_error": detection_error,
        "online_search": online_search,
        "forensics": forensics_out,
        "image": deletion,
        "privacy": {
            "image_deleted": True,
            "temporary_only": True,
            "message": (
                "Your original image has been deleted from our servers. "
                "Only this result was kept — upload again anytime."
            ),
            "stored_at": deletion.get("stored_at"),
            "deleted_at": deletion.get("deleted_at"),
            "lifetime_seconds": deletion.get("lifetime_seconds"),
        },
        "usage": usage,
        "provider": result_payload.get("provider") if result_payload else None,
    }


@router.post("/analysis/start")
async def start_analysis(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    """Validate, store temporarily, and mark analysis active (legacy/stepwise path)."""
    uid = user["uid"]
    data = await file.read()
    message = validate_image_upload(
        filename=file.filename,
        content_type=file.content_type,
        size=len(data),
        data=data,
    )
    if message:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)

    limit_msg = check_can_start(uid)
    if limit_msg:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=limit_msg)

    try:
        usage = mark_analysis_started(uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc

    try:
        request_id = create_analysis_request(uid)
    except Exception as exc:
        mark_analysis_finished(uid)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analysis tracking is temporarily unavailable. Please try again.",
        ) from exc

    try:
        stored = store_temp_image(
            user_id=uid,
            filename=file.filename,
            content_type=file.content_type,
            data=data,
        )
        update_temp_meta(stored["image_id"], request_id=request_id)
    except Exception as exc:
        mark_analysis_finished(uid)
        complete_analysis_request(request_id, status="failure", error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "We could not store your image for analysis. "
                "Nothing was kept on our servers — please try uploading again in a moment."
            ),
        ) from exc

    # Never expose access_token to the browser
    client_image = {k: v for k, v in stored.items() if k != "access_token"}

    return {
        "ok": True,
        "status": "processing",
        "usage": usage,
        "image": client_image,
        "privacy": {
            "temporary_only": True,
            "max_retention_seconds": stored["max_retention_seconds"],
            "message": (
                "Your image is stored only for this analysis and will be deleted "
                "within 60 seconds — including if analysis fails or is cancelled."
            ),
        },
    }


@router.post("/analysis/finish")
async def finish_analysis(
    image_id: str = Form(...),
    outcome: str = Form("success"),
    user: dict = Depends(get_current_user),
):
    """End an analysis and delete the temporary image immediately."""
    uid = user["uid"]
    iid = (image_id or "").strip()
    result = (outcome or "success").strip().lower()
    if result not in _VALID_OUTCOMES:
        result = "failure"

    if not iid:
        raise HTTPException(status_code=400, detail="Missing temporary image id.")

    meta = get_temp_meta(iid)
    if meta and meta.get("user_id") and meta["user_id"] != uid:
        raise HTTPException(status_code=403, detail="That image does not belong to this account.")

    deletion = delete_temp_image(iid, reason=f"analysis_{result}")
    usage = mark_analysis_finished(uid)
    request_id = (meta or {}).get("request_id")
    if request_id:
        complete_analysis_request(request_id, status=result)

    privacy_message = (
        "Your original image has been deleted from our servers. "
        "Only the analysis result was kept for this screen — you can upload again anytime."
    )
    if result == "failure":
        privacy_message = (
            "Analysis could not be completed. Your original image has been deleted. "
            "Please try uploading again when the service is available."
        )
    elif result == "cancelled":
        privacy_message = (
            "Analysis was cancelled. Your original image has been deleted. "
            "You can upload another image whenever you are ready."
        )

    return {
        "ok": True,
        "status": result,
        "outcome": result,
        "usage": usage,
        "image": deletion,
        "privacy": {
            "image_deleted": True,
            "message": privacy_message,
            "stored_at": deletion.get("stored_at"),
            "deleted_at": deletion.get("deleted_at"),
            "lifetime_seconds": deletion.get("lifetime_seconds"),
        },
    }


@router.get("/analysis/temp/{image_id}")
async def temp_image_status(image_id: str, user: dict = Depends(get_current_user)):
    """Inspect temp-image timestamps (for deletion verification / debugging)."""
    uid = user["uid"]
    meta = get_temp_meta(image_id)
    if not meta or (meta.get("user_id") and meta["user_id"] != uid):
        raise HTTPException(status_code=404, detail="Temporary image not found.")
    exists_on_disk = False
    try:
        from pathlib import Path

        exists_on_disk = Path(meta.get("path") or "").exists() and not meta.get("deleted_at")
    except OSError:
        exists_on_disk = False
    return {
        "image_id": meta.get("image_id"),
        "stored_at": meta.get("stored_at"),
        "delete_by": meta.get("delete_by"),
        "deleted_at": meta.get("deleted_at"),
        "delete_reason": meta.get("delete_reason"),
        "retrievable": exists_on_disk,
    }
