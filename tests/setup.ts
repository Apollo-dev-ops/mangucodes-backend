import "dotenv/config";

import { assertTestDatabaseIsLocal, testDatabaseUrl } from "../server/_core/testDatabaseGuard";

/**
 * H3: this runs before every test file. It refuses a remote database host, so a
 * machine with the production URL in `.env` cannot run the suite against it by
 * accident. `ALLOW_REMOTE_TEST_DB=1` is the deliberate override.
 */
assertTestDatabaseIsLocal(testDatabaseUrl());
