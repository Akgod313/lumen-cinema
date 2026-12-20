import { getDB } from "../src/server/local";
import { halls, admissions } from "../src/server/schema";
getDB()
  .then(async (db) =>
    console.log(
      "Database ready.",
      (await db.select().from(halls)).length,
      "halls,",
      (await db.select().from(admissions)).length,
      "tickets",
    ),
  )
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
