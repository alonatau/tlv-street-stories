// The actions this site shares with other agent sites, through its action bridge.
// When another site's assistant calls this site's network, the bridge loads this file in
// a hidden frame on this site's origin, which has no page. Only reads are shared.
//
// js/app.js only draws on a page that has the story list, so importing it here creates
// the data object without touching any page.
import { App } from "../js/app.js";

/**
 * Shares this site's public reads with every agent site.
 *
 * The stories, lines and locations are public on tlvstreets.com and on this page, so any
 * site may read them. Nothing here can see or change a visitor's walk.
 */
class BridgeActions {
  /** Every site on the web: these reads return only what the public page shows. */
  static EVERY_SITE = ["*"];

  static ID = {
    type: "string",
    enum: App.page.storyIds(),
    description: "A story id such as s012, from search_stories, list_walking_lines or find_nearby.",
  };

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.searchAction());
    actions.register(BridgeActions.readStoryAction());
    actions.register(BridgeActions.nearbyAction());
    actions.register(BridgeActions.linesAction());
  }

  static shared(def) {
    return { ...def, effect: "read", availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
  }

  static searchAction() {
    return BridgeActions.shared({
      name: "search_stories",
      description: "Find the people Tel Aviv streets are named after. Names, streets and summaries are in Hebrew, so search with the Hebrew spelling. Empty query with a line lists that line. Returns ids, names, years, street, walking line and a short Hebrew summary.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 80, description: "Hebrew words from a name or street." },
          line: { type: "string", enum: App.page.lines.map((l) => l.name), description: "Optional walking line name." },
        },
      },
      execute: (a) => App.page.search(a.query || "", a.line ?? null, 12),
    });
  }

  static readStoryAction() {
    return BridgeActions.shared({
      name: "read_story",
      description: "Read one person's story: facts, map location, videos, connected people, and one part of the full Hebrew article (textParts says how many). Answer only from this text, and give the tlvstreets.com link from the result.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: BridgeActions.ID,
          part: { type: "integer", minimum: 1, maximum: 80, description: "Which part, starting at 1." },
        },
      },
      execute: (a) => App.page.readStory(a.id, a.part || 1),
    });
  }

  static nearbyAction() {
    return BridgeActions.shared({
      name: "find_nearby",
      description: "List stories whose street is near a story or a point, closest first, with distance in km.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { ...BridgeActions.ID, description: "A story id to search around." },
          lat: { type: "number", minimum: 31.9, maximum: 32.2, description: "Latitude of a point." },
          lng: { type: "number", minimum: 34.6, maximum: 34.9, description: "Longitude of a point." },
          radiusKm: { type: "number", minimum: 0.1, maximum: 5, description: "Radius in km. Default 1." },
        },
      },
      execute: (a) => App.page.nearby({ id: a.id ?? null, lat: a.lat ?? null, lng: a.lng ?? null, radiusKm: a.radiusKm || 1 }),
    });
  }

  static linesAction() {
    return BridgeActions.shared({
      name: "list_walking_lines",
      description: "List the 8 walking lines and their stops (ids and Hebrew names) in route order.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({ ok: true, lines: App.page.listLines() }),
    });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
