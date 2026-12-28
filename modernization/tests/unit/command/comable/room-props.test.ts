import { describe, expect, it } from "vitest";
import { roomProps } from "../../../../runtime/command/comable/room-props.js";

describe("roomProps ROOMSETTING authority", () => {
  it("uses the open-air hot-spring flags instead of the legacy shrine table", () => {
    expect(roomProps("神社:温泉")).toEqual({
      indoor: false,
      bath: true,
      private: false,
      training: false,
    });
  });

  it("uses full upstream training semantics for the shrine plaza", () => {
    expect(roomProps("神社:大广场")).toEqual({
      indoor: false,
      bath: false,
      private: false,
      training: true,
    });
  });

  it("does not revive legacy properties for an explicit zero-bit room", () => {
    expect(roomProps("神社:夢幻遺跡・艦橋")).toEqual({
      indoor: false,
      bath: false,
      private: false,
      training: false,
    });
  });
});
