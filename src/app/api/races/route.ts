import { AppError } from "@/lib/errors";
import { errorJson, json } from "@/server/http";
import { getWagerRaceLeaderboard, type RaceWindow } from "@/server/vip-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const rawWindow = url.searchParams.get("window") ?? "daily";
    if (rawWindow !== "daily" && rawWindow !== "weekly") {
      throw new AppError("VALIDATION_ERROR", 400, "window must be 'daily' or 'weekly'");
    }
    const window: RaceWindow = rawWindow;
    const leaderboard = await getWagerRaceLeaderboard(window, 15);
    return json(leaderboard);
  } catch (error) {
    return errorJson(error);
  }
}
