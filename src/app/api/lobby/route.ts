import { getLobby } from "@/server/table-service";
import { errorJson, json } from "@/server/http";
import { publicTable } from "@/server/views";
import { GAME_TYPES, MATCH_FORMATS, type GameType, type MatchFormat } from "@/types/domain";

export const dynamic = "force-dynamic";

function parseCents(value: string | null): bigint | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  return BigInt(value);
}

/** GET /api/lobby?gameType=RPS&format=BO3&minWagerCents=500&maxWagerCents=2000 */
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const gameType = GAME_TYPES.find((g) => g === params.get("gameType")) as GameType | undefined;
    const format = MATCH_FORMATS.find((f) => f === params.get("format")) as MatchFormat | undefined;

    const rows = await getLobby({
      gameType,
      format,
      minWagerCents: parseCents(params.get("minWagerCents")),
      maxWagerCents: parseCents(params.get("maxWagerCents")),
    });
    // Never publish serverSeed for an open table — only its hash.
    const tables = rows.map(({ host, ...table }) => ({ ...publicTable(table), host }));
    return json({ tables });
  } catch (error) {
    return errorJson(error);
  }
}
