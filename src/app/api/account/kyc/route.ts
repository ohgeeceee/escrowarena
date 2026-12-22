import { z } from "zod";
import { requireUserId } from "@/server/auth";
import { listUserKycSubmissions, submitKycVerification } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const SubmitKycBody = z.object({
  fullLegalName: z.string().trim().min(2, "Full legal name is required").max(120),
  dateOfBirth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
  country: z.string().trim().min(2, "Country is required").max(80),
  documentType: z.enum(["PASSPORT", "DRIVERS_LICENSE", "NATIONAL_ID"]),
  documentNumber: z.string().trim().min(4, "Document number must be at least 4 characters").max(40),
  documentFrontData: z.string().min(32, "Front photo of your ID is required"),
  documentBackData: z.string().nullable().optional(),
  selfieData: z.string().nullable().optional(),
  userNote: z.string().max(300).nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const userId = await requireUserId(req);
    const data = await listUserKycSubmissions(userId);
    return json(data);
  } catch (error) {
    return errorJson(error);
  }
}

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(SubmitKycBody, await req.json().catch(() => null));
    const submission = await submitKycVerification({
      userId,
      ...body,
    });
    return json(
      {
        submission: {
          id: submission.id,
          status: submission.status,
          fullLegalName: submission.fullLegalName,
          documentType: submission.documentType,
          documentNumberLast4: submission.documentNumberLast4,
          createdAt: submission.createdAt,
        },
      },
      201,
    );
  } catch (error) {
    return errorJson(error);
  }
}
