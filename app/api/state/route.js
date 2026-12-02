import { getState } from "@/lib/db";
import { withUser } from "@/lib/session";
export const dynamic = "force-dynamic";
// no-store: a browser must never answer this from its cache, or old card dates would come back
export const GET = withUser(async (req, user) => Response.json(await getState(user.id), { headers: { "Cache-Control": "no-store" } }));
