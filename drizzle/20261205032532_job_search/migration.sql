CREATE VIRTUAL TABLE job_search USING fts5(repository, branch, workflow, name, title, actor, sha, pull, run, job, content='', contentless_delete=1, tokenize='trigram');
--> statement-breakpoint
CREATE VIEW job_search_rows AS
SELECT jobs.rowid AS id, jobs.repo_id, jobs.run_id, jobs.attempt,
    repositories.full_name AS repository,
    COALESCE(runs.head_branch, jobs.head_branch) AS branch,
    jobs.workflow_name AS workflow,
    jobs.name AS name,
    runs.title AS title,
    runs.actor AS actor,
    COALESCE(runs.head_sha, jobs.head_sha) AS sha,
    '#' || runs.pr_number AS pull,
    CAST(jobs.run_id AS TEXT) AS run,
    CAST(jobs.job_id AS TEXT) AS job
FROM jobs
LEFT JOIN repositories ON repositories.repo_id = jobs.repo_id
LEFT JOIN runs ON runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id AND runs.attempt = jobs.attempt;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_insert AFTER INSERT ON jobs
BEGIN
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE id = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_update AFTER UPDATE OF repo_id, job_id, run_id, attempt, name, workflow_name, head_branch, head_sha ON jobs
WHEN old.repo_id IS NOT new.repo_id OR old.job_id IS NOT new.job_id OR old.run_id IS NOT new.run_id OR old.attempt IS NOT new.attempt OR old.name IS NOT new.name OR old.workflow_name IS NOT new.workflow_name OR old.head_branch IS NOT new.head_branch OR old.head_sha IS NOT new.head_sha
BEGIN
    DELETE FROM job_search WHERE rowid = old.rowid;
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE id = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_delete AFTER DELETE ON jobs
BEGIN
    DELETE FROM job_search WHERE rowid = old.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_insert AFTER INSERT ON runs
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_update AFTER UPDATE OF head_branch, head_sha, title, actor, pr_number ON runs
WHEN old.head_branch IS NOT new.head_branch OR old.head_sha IS NOT new.head_sha OR old.title IS NOT new.title OR old.actor IS NOT new.actor OR old.pr_number IS NOT new.pr_number
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_delete AFTER DELETE ON runs
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = old.repo_id AND run_id = old.run_id AND attempt = old.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = old.repo_id AND run_id = old.run_id AND attempt = old.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_insert AFTER INSERT ON repositories
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_update AFTER UPDATE OF full_name ON repositories
WHEN old.full_name IS NOT new.full_name
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_delete AFTER DELETE ON repositories
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = old.repo_id);
END;
--> statement-breakpoint
INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows;
