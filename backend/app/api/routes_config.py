import logging
from typing import Any, Dict, List, Optional
from uuid import UUID
from fastapi import APIRouter, HTTPException, status

from app.core.supabase_client import get_supabase_client
from app.services.stream_manager import stream_manager
from app.services.detector_tracker import detector_service
from app.services.capture_logger import capture_logger
from app.schemas.payload_schemas import (
    CameraCode,
    CameraConfigResponse,
    CameraConfigUpdate,
    CameraStatus,
    ModelSwitchRequest,
    ModelSwitchResponse,
)

logger = logging.getLogger("siloter.routes_config")

router = APIRouter(prefix="/api", tags=["Configuration"])


@router.get("/cameras", response_model=List[CameraConfigResponse])
def get_camera_configurations():
    """
    Retrieves configuration details for all 3 BTM CCTV cameras
    including onboarding status, normalized ROI polygons, and duration thresholds.
    """
    supabase = get_supabase_client()
    if supabase:
        try:
            res = supabase.table("camera_configs").select("*").execute()
            if res.data and len(res.data) > 0:
                # Merge dynamic online statuses from workers
                configs = []
                for raw_item in res.data:
                    if isinstance(raw_item, dict):
                        row = dict(raw_item)
                        worker = stream_manager.get_worker(str(row.get("camera_code", "")))
                        row["status"] = worker.status if worker else CameraStatus.OFFLINE
                        configs.append(CameraConfigResponse.model_validate(row))
                if configs:
                    return configs
        except Exception as e:
            logger.warning(f"Could not load camera_configs from Supabase ({e}). Using worker memory.")

    # Fallback to in-memory worker configurations
    configs = []
    statuses = stream_manager.get_all_statuses()
    for code, info in statuses.items():
        worker = stream_manager.get_worker(code)
        cam_uuid = UUID(capture_logger.get_or_create_camera_uuid(code))

        configs.append(
            CameraConfigResponse(
                id=cam_uuid,
                camera_code=CameraCode(code),
                camera_name=info["camera_name"],
                stream_url=worker.stream_url if worker else None,
                resolution_width=info["resolution"]["width"],
                resolution_height=info["resolution"]["height"],
                roi_polygon=info["roi_polygon"],
                threshold_seconds=info["threshold_seconds"],
                is_configured=info["is_configured"],
                status=worker.status if worker else CameraStatus.OFFLINE,
            )
        )
    return configs


@router.put("/cameras/{camera_code}/config", response_model=CameraConfigResponse)
def update_camera_configuration(camera_code: str, payload: CameraConfigUpdate):
    """
    Updates ROI polygon and stationary duration threshold from Onboarding / Settings.
    Saves to Supabase PostgreSQL and hot-reloads memory state of the camera worker immediately.
    """
    valid_codes = [c.value for c in CameraCode]
    code = camera_code.strip().lower()

    if code not in valid_codes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Camera code '{camera_code}' not found. Supported: {valid_codes}",
        )

    worker = stream_manager.get_worker(code)
    if not worker:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Camera worker for '{code}' is not initialized.",
        )

    def _has_valid_roi(raw_roi: Any) -> bool:
        if not raw_roi or not isinstance(raw_roi, list):
            return False
        first = raw_roi[0]
        if isinstance(first, (list, tuple)) and len(first) > 0 and isinstance(first[0], (list, tuple)):
            return any(isinstance(p, list) and len(p) >= 3 for p in raw_roi)
        return len(raw_roi) >= 3

    # Tentukan flag is_configured secara presisi tanpa menimpa ROI saat hanya mengubah threshold
    if payload.is_configured is not None:
        effective_is_configured = payload.is_configured
    elif payload.roi_polygon is not None:
        effective_is_configured = _has_valid_roi(payload.roi_polygon)
    else:
        effective_is_configured = worker.is_configured

    # 1. Update live worker in memory on-the-fly
    stream_manager.update_camera_config(
        camera_code=code,
        roi_polygon=payload.roi_polygon,
        threshold_seconds=payload.threshold_seconds,
        stream_url=payload.stream_url,
        is_configured=effective_is_configured,
    )

    try:
        from app.services.loitering_engine import loitering_engine
        loitering_engine.reset_camera_state(code)
    except Exception as e:
        logger.warning(f"Could not reset loitering engine state for '{code}': {e}")

    # 2. Persist to Supabase if configured
    supabase = get_supabase_client()
    if supabase:
        try:
            update_data: Dict[str, Any] = {
                "is_configured": effective_is_configured
            }
            if payload.roi_polygon is not None:
                update_data["roi_polygon"] = payload.roi_polygon
            if payload.threshold_seconds is not None:
                update_data["threshold_seconds"] = payload.threshold_seconds
            if payload.stream_url is not None:
                update_data["stream_url"] = payload.stream_url

            res = supabase.table("camera_configs").update(update_data).eq("camera_code", code).execute()
            if res.data and len(res.data) > 0 and isinstance(res.data[0], dict):
                row = dict(res.data[0])
                row["status"] = worker.status
                return CameraConfigResponse.model_validate(row)
        except Exception as e:
            logger.error(f"Failed to persist camera config update to Supabase: {e}")

    # Fallback response from updated worker
    cam_uuid = UUID(capture_logger.get_or_create_camera_uuid(code))

    return CameraConfigResponse(
        id=cam_uuid,
        camera_code=CameraCode(code),
        camera_name=worker.camera_name,
        stream_url=worker.stream_url,
        resolution_width=worker.width,
        resolution_height=worker.height,
        roi_polygon=worker.roi_polygon,
        threshold_seconds=worker.threshold_seconds,
        is_configured=worker.is_configured,
        status=worker.status,
    )


@router.post("/cameras/reset-all-rois")
def reset_all_camera_rois():
    """
    Emergency and testing utility: Resets all CCTV camera ROI polygons to []
    and is_configured to False, both in worker memory and in Supabase.
    Removes all yellow polygon overlays from live stream feeds instantly.
    """
    valid_codes = [c.value for c in CameraCode]
    supabase = get_supabase_client()

    for code in valid_codes:
        stream_manager.update_camera_config(
            camera_code=code,
            roi_polygon=[],
            is_configured=False,
        )
        try:
            from app.services.loitering_engine import loitering_engine
            loitering_engine.reset_camera_state(code)
        except Exception:
            pass

    if supabase:
        try:
            supabase.table("camera_configs").update({
                "roi_polygon": [],
                "is_configured": False
            }).neq("camera_code", "dummy_non_existent").execute()
            logger.info("Successfully reset all camera_configs ROI in Supabase to empty.")
        except Exception as e:
            logger.warning(f"Could not reset camera_configs in Supabase: {e}")

    return {
        "status": "success",
        "message": "All camera ROI polygons have been successfully reset to empty ([]) and deactivated."
    }


@router.get("/model/status", tags=["Model Registry"])
def get_model_status():
    """Returns active YOLO model and tracker configurations."""
    return detector_service.get_status()


@router.post("/model/switch", response_model=ModelSwitchResponse, tags=["Model Registry"])
def switch_active_model(payload: ModelSwitchRequest):
    """
    Verifies that YOLOv8s ONNX is the active locked production model.
    Thread-safe and requires no server restart.
    """
    success, message = detector_service.switch_model(payload.model_name.value)
    return ModelSwitchResponse(
        success=success,
        active_model=detector_service.active_display_name,
        model_weight_file=detector_service.active_weight_path.name,
        message=message,
    )

