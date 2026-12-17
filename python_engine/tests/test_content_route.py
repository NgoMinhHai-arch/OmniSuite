import pytest
from httpx import ASGITransport, AsyncClient

from python_engine.core.config import get_settings
from python_engine.main import app


@pytest.mark.asyncio
async def test_content_job_not_found():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get(
            "/api/content/jobs/not-found",
            headers={"x-internal-token": get_settings().INTERNAL_TOKEN},
        )
    assert response.status_code == 404



@pytest.mark.asyncio
async def test_content_workflow(monkeypatch):
    from python_engine.services import content_service
    from python_engine.schemas.content_schemas import ContentOutlineResponse, ResearchPayload

    async def outline(req):
        return ContentOutlineResponse(
            outline="## Mở đầu", tavilyContext="",
            research=ResearchPayload(query=req.keyword, context=""),
        )

    async def section(req, context):
        return f"{req.sectionTitle} - {req.keyword}"

    monkeypatch.setattr(content_service, "generate_outline", outline)
    monkeypatch.setattr(content_service, "generate_section", section)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post(
            "/api/content/workflow",
            json={"keyword": "cà phê"},
            headers={"x-internal-token": get_settings().INTERNAL_TOKEN},
        )
    assert response.status_code == 200
    assert "Mở đầu - cà phê" in response.json()["article"]
