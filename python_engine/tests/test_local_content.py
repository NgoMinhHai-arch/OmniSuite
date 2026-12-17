import asyncio

import httpx
import pytest
from pydantic import ValidationError

from python_engine.schemas.content_schemas import BulkContentJobRequest
from python_engine.services import content_queue, litellm_client


def test_empty_queue_rejected():
    with pytest.raises(ValidationError):
        BulkContentJobRequest(variants=[])


@pytest.mark.asyncio
async def test_local_queue_preserves_variants_and_bypasses_proxy(monkeypatch):
    calls = []

    async def post(self, url, *, headers, json):
        calls.append((url, json["model"]))
        text = "## Nội dung" if json["temperature"] == 0.4 else "Bài viết thử"
        return httpx.Response(200, request=httpx.Request("POST", url),
                              json={"choices": [{"message": {"content": text}}]})

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    monkeypatch.setattr(litellm_client.settings, "LITELLM_BASE_URL", "https://proxy.invalid")
    queue = content_queue.ContentQueueService()
    job = await queue.create_job(BulkContentJobRequest(
        provider="Ollama", modelName="local:latest", customBaseUrl="http://127.0.0.1:11434",
        variants=[{"keyword": "test", "secondaryKeywords": v} for v in ("a", "b")],
    ))
    await asyncio.wait_for(queue._tasks[job.id], timeout=5)
    assert job.status == "completed", job.error
    assert job.progress.completed == job.progress.total == len(job.results) == 2
    assert calls == [("http://127.0.0.1:11434/v1/chat/completions", "local:latest")] * 4
    await queue.cancel_job(job.id)
    assert job.status == "completed"
    assert job.id not in queue._tasks


@pytest.mark.asyncio
async def test_cancel_running_job(monkeypatch):
    started = asyncio.Event()

    async def generate(*args):
        started.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(content_queue, "generate_bulk_item", generate)
    queue = content_queue.ContentQueueService()
    job = await queue.create_job(BulkContentJobRequest(variants=[{"keyword": "test"}]))
    task = queue._tasks[job.id]
    await asyncio.wait_for(started.wait(), timeout=2)
    await queue.cancel_job(job.id)
    await task
    assert job.status == "cancelled"
    assert job.progress.currentKeyword is None
    assert not job.results
