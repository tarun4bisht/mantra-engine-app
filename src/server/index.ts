import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerApiRoutes } from "./api.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
registerApiRoutes(app);

if (process.env.NODE_ENV === "production") {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDir = path.resolve(__dirname, "../../dist/client");
  app.use(express.static(clientDir));
  app.get("*", (_req: Request, res: Response) => {
    res.sendFile(path.join(clientDir, "index.html"));
  });
}

app.listen(port, "0.0.0.0", () => {
  console.log(`Mantra Engine listening on port ${port}`);
});
