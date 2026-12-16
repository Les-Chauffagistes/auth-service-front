import { config } from "@/lib/config";
import { createOAuthApi } from "@/lib/oauth";

export const oauthApi = createOAuthApi(() => config.AUTH_API_URL);
