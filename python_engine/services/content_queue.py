from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import uuid4

from python_engine.schemas.content_schemas import (
    BulkContentJobRequest,
    BulkContentJobStatus,
    JobProgress,
)
from python_engine.services.content_service import GenerationRuntime, generate_bulk_item


def _now() -> datetime:
    return datetime.now(timezone.utc)


class ContentQueueService:
    def __init__(self) -> None:
        self._jobs: dict[str, BulkContentJobStatus] = {}
        self._tasks: dict[str, asyncio.Task] = {}
        self._lock = asyncio.Lock()

    async def create_job(self, req: BulkContentJobRequest) -> BulkContentJobStatus:
        job_id = str(uuid4())
        status = BulkContentJobStatus(
            id=job_id,
            status="queued",
            progress=JobProgress(completed=0, total=len(req.variants), currentKeyword=None),
            createdAt=_now(),
            updatedAt=_now(),
            results=[],
        )
        async with self._lock:
            self._jobs[job_id] = status
        task = asyncio.create_task(self._run_job(job_id, req))
        self._tasks[job_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(job_id, None))
        return status

    async def get_job(self, job_id: str) -> BulkContentJobStatus | None:
        async with self._lock:
            return self._jobs.get(job_id)

    async def cancel_job(self, job_id: str) -> BulkContentJobStatus | None:
        async with self._lock:
            job = self._jobs.get(job_id)
            if job and job.status in {"queued", "running"}:
                job.status = "cancelled"
                job.progress.currentKeyword = None
                job.updatedAt = _now()
                task = self._tasks.get(job_id)
                if task:
                    task.cancel()
            return job

    async def _run_job(self, job_id: str, req: BulkContentJobRequest) -> None:
        try:
            async with self._lock:
                job = self._jobs[job_id]
                job.status = "running"
                job.updatedAt = _now()

            runtime = GenerationRuntime(
                provider=req.provider,
                model_name=req.modelName,
                api_key=req.apiKey,
                custom_base_url=req.customBaseUrl,
                tavily_api_key=req.tavilyApiKey,
            )
            for index, variant in enumerate(req.variants):
                async with self._lock:
                    job = self._jobs[job_id]
                    if job.status == "cancelled":
                        return
                    job.progress.currentKeyword = variant.keyword
                    job.updatedAt = _now()

                result = await generate_bulk_item(variant, runtime)

                async with self._lock:
                    job = self._jobs[job_id]
                    if job.status == "cancelled":
                        return
                    job.results.append(result)
                    job.progress.completed = min(index + 1, job.progress.total)
                    job.updatedAt = _now()

                if index + 1 < len(req.variants):
                    delay = {"openrouter": 0.85, "ollama": 0.45}.get(req.provider.strip().lower())
                    if delay:
                        await asyncio.sleep(delay)

            async with self._lock:
                job = self._jobs[job_id]
                if job.status != "cancelled":
                    job.status = "completed"
                    job.progress.currentKeyword = None
                    job.updatedAt = _now()
        except asyncio.CancelledError:
            async with self._lock:
                job = self._jobs.get(job_id)
                if job:
                    job.status = "cancelled"
                    job.updatedAt = _now()
            return
        except Exception as exc:  # noqa: BLE001
            async with self._lock:
                job = self._jobs.get(job_id)
                if job and job.status != "cancelled":
                    job.progress.currentKeyword = None
                    job.status = "failed"
                    job.error = str(exc)
                    job.updatedAt = _now()


content_queue_service = ContentQueueService()

