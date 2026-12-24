import { completeTerminalCommand, executeTerminalCommand } from "./terminalEngine";

describe("terminalEngine", () => {
  it("parses a known project command without evaluating input", () => {
    const result = executeTerminalCommand("project neuraloc");

    expect(result.lines[0]).toContain("NeuraLoc-Core");
    expect(result.lines.join(" ")).toContain("Verified pinned llama.cpp");
  });

  it("reports Traelyx's connected checkpoint without promoting partial alerts or scoring", () => {
    const project = executeTerminalCommand("project traelyx");
    const now = executeTerminalCommand("now");

    expect(project.lines.join(" ")).toContain("M0–M5, M6.1–M6.7, and the M7 engineering wrap-up (2026-11-17) are complete");
    expect(now.lines[0]).toContain("Traelyx");
    expect(now.lines.join(" ")).toContain("M6.8 Guardian acceptance still open");
    expect(now.lines.join(" ")).toContain("experimental synthetic baseline");
    expect(now.lines.join(" ")).toContain("M6.8 physical/vehicle acceptance");
    expect(now.lines.join(" ")).toContain("M8.10 release-readiness checks for the staged candidate complete");
  });

  it("returns a useful response for an unknown command", () => {
    const result = executeTerminalCommand("rm -rf /");

    expect(result.lines[0]).toBe("command not found: rm -rf /");
    expect(result.action).toBeUndefined();
  });

  it("finds the active Sable project while keeping Traelyx current", () => {
    const result = executeTerminalCommand("project sable");
    expect(result.lines[0]).toBe("Sable-AI // ACTIVE");
    expect(result.lines.join(" ")).toContain("hosted Groq or Google Vertex AI inference");
    expect(result.lines.join(" ")).toContain("https://github.com/atrx07/Sable-AI");
    expect(result.action).toBeUndefined();
    expect(completeTerminalCommand("project sab")).toBe("project sable");
    expect(executeTerminalCommand("now").lines[0]).toContain("Traelyx");
  });

  it("changes only allowlisted visitor modes", () => {
    expect(executeTerminalCommand("mode developer")).toMatchObject({
      action: "mode",
      mode: "developer",
    });
    expect(executeTerminalCommand("mode admin").action).toBeUndefined();
  });

  it("completes only a unique known command", () => {
    expect(completeTerminalCommand("project neur")).toBe("project neuraloc");
    expect(completeTerminalCommand("project ")).toBe("project ");
  });
});
