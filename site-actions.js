// Registers this website's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of the page object that js/app.js keeps in App.page, so the
// assistant and the page's own buttons follow one set of rules. Methods return
// {ok: false, reason, field} when they refuse input, before changing anything.
// This module imports js/app.js by the same URL index.html loads it from.
import { App } from "./js/app.js";

const ID = {
  type: "string",
  enum: App.page.storyIds(),
  description: "A story id such as s012, from website_search_stories, website_list_walking_lines or website_find_nearby.",
};

/** Describes the site's operations as actions the agents can call. */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.stateAction());
    actions.register(SiteActions.searchAction());
    actions.register(SiteActions.readStoryAction());
    actions.register(SiteActions.nearbyAction());
    actions.register(SiteActions.linesAction());
    actions.register(SiteActions.addAction());
    actions.register(SiteActions.removeAction());
    actions.register(SiteActions.useLineAction());
    actions.register(SiteActions.openAction());
  }

  static stateAction() {
    return {
      name: "get_page_state",
      description: "Read what this site is, its walking lines, and the visitor's current walk on the page: stops in walking order, distance, minutes and a Google Maps walking-directions link. Call it before answering about the walk, and again in each turn that needs it: the visitor can also change the walk on the page.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static searchAction() {
    return {
      name: "search_stories",
      description: "Find the people Tel Aviv streets are named after. Names, streets and summaries are in Hebrew, so search with the Hebrew spelling (translate an English name such as Rothschild to רוטשילד, Dizengoff to דיזנגוף). Empty query with a line lists that line. Returns ids, names, years, street, walking line and a short Hebrew summary. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 80, description: "Hebrew words from a name or street. May be empty when line is given." },
          line: { type: "string", enum: App.page.lines.map((l) => l.name), description: "Optional walking line name to search within." },
        },
      },
      execute: (a) => App.page.search(a.query || "", a.line ?? null, 12),
    };
  }

  static readStoryAction() {
    return {
      name: "read_story",
      description: "Read one person's story: facts, map location, videos, connected people, and one part of the full Hebrew article (about 4,500 characters per part; textParts says how many). Answer only from this text, in the visitor's language. Part 1 is almost always enough. Read at most 3 parts per answer, one at a time, never in parallel. Changes nothing on the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: ID,
          part: { type: "integer", minimum: 1, maximum: 80, description: "Which part of the article, starting at 1." },
        },
      },
      execute: (a) => App.page.readStory(a.id, a.part || 1),
    };
  }

  static nearbyAction() {
    return {
      name: "find_nearby",
      description: "List stories whose street is near a story, or near a point the visitor gave, closest first, with distance in km. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { ...ID, description: "A story id to search around." },
          lat: { type: "number", minimum: 31.9, maximum: 32.2, description: "Latitude, only if the visitor gave a point." },
          lng: { type: "number", minimum: 34.6, maximum: 34.9, description: "Longitude, only if the visitor gave a point." },
          radiusKm: { type: "number", minimum: 0.1, maximum: 5, description: "Search radius in km. Default 1." },
        },
      },
      execute: (a) => App.page.nearby({ id: a.id ?? null, lat: a.lat ?? null, lng: a.lng ?? null, radiusKm: a.radiusKm || 1 }),
    };
  }

  static linesAction() {
    return {
      name: "list_walking_lines",
      description: "List the 8 walking lines and their stops (ids and Hebrew names) in route order. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({ ok: true, lines: App.page.listLines() }),
    };
  }

  static addAction() {
    return {
      name: "add_to_walk",
      description: "Only when the visitor asks: add stories to the walk shown on the page (at most 10 stops). The page orders stops by walking distance. Returns the updated walk with its directions link, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: { ids: { type: "array", items: ID, minItems: 1, maxItems: 10, description: "Story ids to add." } },
      },
      execute: (a) => App.page.addToWalk(a.ids),
    };
  }

  static removeAction() {
    return {
      name: "remove_from_walk",
      description: "Only when the visitor asks: remove stories from the walk on the page. Returns the updated walk, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: { ids: { type: "array", items: ID, minItems: 1, maxItems: 10, description: "Story ids to remove." } },
      },
      execute: (a) => App.page.removeFromWalk(a.ids),
    };
  }

  static useLineAction() {
    return {
      name: "use_line_as_walk",
      description: "Only when the visitor asks: replace the walk on the page with one walking line's first 10 stops. Returns the new walk.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["line"],
        properties: { line: { type: "string", enum: App.page.lines.map((l) => l.name), description: "Walking line name." } },
      },
      execute: (a) => App.page.useLine(App.page.lines.find((l) => l.name === a.line).id),
    };
  }

  static openAction() {
    return {
      name: "open_story_on_page",
      description: "Only when the visitor asks to see or read a story on the page: open it in the story panel. Returns ok and the story name.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: { id: ID },
      },
      execute: (a) => App.page.openStory(a.id, 1),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
