/**
 * @jest-environment node
 */
jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));
jest.mock("@/lib/documents/query", () => ({ signOne: async () => null }));
import { streetOf } from "../store";

test("a job's street in one line, with its suburb when the line hasn't one", () => {
  expect(streetOf("12 Harbour Rd\nManly NSW 2095", "Manly")).toBe("12 Harbour Rd, Manly");
  expect(streetOf("12 Harbour Rd, Manly NSW 2095", "Manly")).toBe("12 Harbour Rd, Manly");
  expect(streetOf("5 Pittwater Rd Mona Vale", "Mona Vale")).toBe("5 Pittwater Rd Mona Vale");
  expect(streetOf(null, "Avalon")).toBe("Avalon");
  expect(streetOf("", "")).toBeNull();
});
