/** Uploaded KYC files: signed-in admins only, every view is recorded, nothing is cached. */
import { eq } from "drizzle-orm";
import type { Express } from "express";
import { shopKycApplications, shopKycDocuments } from "../drizzle/schema";
import { writeAuditLog } from "./audit";
import { getDb } from "./db";
import { decryptBytes } from "./kyc-crypto";
import { aad } from "./kyc-service";
import { sdk } from "./_core/sdk";

export function registerKycFileRoutes(app: Express) {
  app.get("/api/kyc/documents/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await sdk.authenticateRequest(req).catch(() => null);
    if (!user) return void res.status(401).send("Please log in");
    if (user.role !== "admin") return void res.status(403).send("Not allowed");
    try {
      const db = await getDb();
      const id = Number(req.params.id);
      if (!db || !Number.isInteger(id)) return void res.status(404).send("Not found");
      const [row] = await db.select({ doc: shopKycDocuments, userId: shopKycApplications.userId }).from(shopKycDocuments).innerJoin(shopKycApplications, eq(shopKycApplications.id, shopKycDocuments.applicationId)).where(eq(shopKycDocuments.id, id)).limit(1);
      if (!row) return void res.status(404).send("Not found");
      const bytes = decryptBytes(row.doc.data, aad({ userId: row.userId }, row.doc.docType));
      await writeAuditLog({ actor: user, action: "kyc_document_opened", targetUserId: row.userId, details: { documentId: id }, req: req as never });
      res.setHeader("Content-Type", row.doc.mimeType);
      res.setHeader("Content-Disposition", `inline; filename="kyc-${id}.${row.doc.mimeType.split("/")[1]}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(bytes);
    } catch (error) {
      console.error("[KYC] Could not open document:", error instanceof Error ? error.message : error);
      res.status(500).send("Could not open the document");
    }
  });
}
