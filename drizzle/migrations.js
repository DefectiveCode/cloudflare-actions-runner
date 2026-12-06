import m0000 from './20261203004257_baseline/migration.sql';
import m0001 from './20261203040057_app_owner_type/migration.sql';
import m0002 from './20261204050202_user_timezone/migration.sql';
import m0003 from './20261204054657_jobs_run/migration.sql';
import m0004 from './20261204130614_jobs_rerun/migration.sql';
import m0005 from './20261204132353_run_fork/migration.sql';
import m0006 from './20261204133744_launch_started/migration.sql';
import m0007 from './20261204150145_launch_output/migration.sql';
import m0008 from './20261204150848_email_reports/migration.sql';
import m0009 from './20261205032532_job_search/migration.sql';
import m0010 from './20261206032405_member_sign_in/migration.sql';

  export default {
    migrations: {
      "20261203004257_baseline": m0000,
"20261203040057_app_owner_type": m0001,
"20261204050202_user_timezone": m0002,
"20261204054657_jobs_run": m0003,
"20261204130614_jobs_rerun": m0004,
"20261204132353_run_fork": m0005,
"20261204133744_launch_started": m0006,
"20261204150145_launch_output": m0007,
"20261204150848_email_reports": m0008,
"20261205032532_job_search": m0009,
"20261206032405_member_sign_in": m0010
}
  }
  