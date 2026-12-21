-- Only one import may run at a time.
CREATE UNIQUE INDEX "ImportRun_one_running" ON "ImportRun" ((1)) WHERE status = 'running';
