"""One in-flight generation for the portal's single named GPU session."""
from concurrent.futures import ThreadPoolExecutor
from time import monotonic
from uuid import uuid4


class WritingJobs:
    # Start and poll are serialized by the web server's write_lock.
    def __init__(self):
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.job = None
        self.expires = 0

    def busy(self):
        return self.job is not None and not self.job.done()

    def start(self, project_id, action):
        if self.busy() or (self.job is not None and monotonic() < self.expires):
            raise ValueError("別の執筆処理が進行中です。完了を待ってください。")
        self.key = (project_id, uuid4().hex)
        self.job = self.pool.submit(action)
        self.job.add_done_callback(self._expire)
        return {"writingJob":self.key[1]}

    def _expire(self, future):
        if future is self.job:
            self.expires = monotonic()+60

    def poll(self, project_id, key):
        if self.job is None or self.key != (project_id,key):
            raise ValueError("執筆結果が見つかりません。原稿一覧を確認してください。")
        if self.busy():
            return {"writingJob":key}
        job, self.job = self.job, None
        return job.result()
