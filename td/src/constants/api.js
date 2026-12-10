const configuredBackendUrl =
  import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL || "";
const backendUrl = (configuredBackendUrl.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000" : ""))
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

export const API_BASE_URL = backendUrl ? `${backendUrl}/api` : "";

export function getApiBaseUrl() {
  if (!API_BASE_URL) {
    throw new Error(
      "The backend API URL is not configured. Set VITE_API_URL to the deployed backend origin and rebuild the frontend.",
    );
  }

  if (import.meta.env.PROD) {
    let backendOrigin;
    try {
      backendOrigin = new URL(backendUrl);
    } catch {
      throw new Error(
        "In production, VITE_API_URL must be an absolute HTTPS backend origin.",
      );
    }

    const hostname = backendOrigin.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "");
    const isLoopback =
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname === "::1" ||
      /^127(?:\.\d{1,3}){3}$/.test(hostname);

    if (backendOrigin.protocol !== "https:" || isLoopback) {
      throw new Error(
        "In production, VITE_API_URL must use the deployed backend's HTTPS origin, not localhost or HTTP.",
      );
    }
  }

  return API_BASE_URL;
}
