import { listPaymentMethods } from "@/server/wallet-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const methods = await listPaymentMethods(true);
    return json({ methods });
  } catch (error) {
    return errorJson(error);
  }
}
