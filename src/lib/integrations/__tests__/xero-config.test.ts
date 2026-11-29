/** @jest-environment node */
jest.mock("xero-node", () => ({ XeroClient: jest.fn() }));

import { xeroConfig, xeroRedirectBase } from "../xero";

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });

describe("where Xero sends the browser back", () => {
  it("is the address the Xero app knows, for production", () => {
    delete process.env.XERO_REDIRECT_BASE;
    expect(xeroRedirectBase("https://go.hey-tiff.com")).toBe("https://heytiff.vercel.app");
  });
  it("is the app's own address anywhere else", () => {
    delete process.env.XERO_REDIRECT_BASE;
    expect(xeroRedirectBase("http://localhost:3000")).toBe("http://localhost:3000");
  });
  it("can be set once the Xero app lists the new address", () => {
    process.env.XERO_REDIRECT_BASE = "https://go.hey-tiff.com";
    expect(xeroRedirectBase("https://go.hey-tiff.com")).toBe("https://go.hey-tiff.com");
  });
  it("ends at the callback", () => {
    delete process.env.XERO_REDIRECT_BASE;
    process.env.XERO_CLIENT_ID = "id";
    process.env.XERO_CLIENT_SECRET = "secret";
    process.env.APP_BASE_URL = "https://go.hey-tiff.com";
    expect(xeroConfig()!.redirectUri).toBe("https://heytiff.vercel.app/api/integrations/xero/callback");
  });
});
