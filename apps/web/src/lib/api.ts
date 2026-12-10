import { ApiClient } from "@gpi/api-client";
import { API_URL } from "./env";

/** One client for the browser: cookies are httpOnly, so no token ever touches JavaScript. */
export const api = new ApiClient({ baseUrl: API_URL });
