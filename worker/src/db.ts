import { Pool } from "pg";
import { databaseOptions } from "./connection-options";

export const db = new Pool(databaseOptions());
