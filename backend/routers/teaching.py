from fastapi import APIRouter, Response

from detection.general_cues import static_library

router = APIRouter(tags=["teaching"])


@router.get("/teaching/tips")
async def teaching_tips(response: Response):
    """General tips for checking an image, grouped by category.

    No auth: the content is static and holds no user data. The Results page loads it when
    /analysis/run returns teaching.source == "static".
    """
    response.headers["Cache-Control"] = "public, max-age=3600"
    return static_library()
