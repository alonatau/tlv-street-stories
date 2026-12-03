# Tel Aviv Street Stories: an open agentic website

Who are Tel Aviv's streets named after? This site holds 103 stories from
[tlvstreets.com](https://www.tlvstreets.com/), grouped into 8 walking lines, with a walk
planner and an AI street guide that runs in your browser.

Ask the guide in any language. It searches the stories, reads the Hebrew articles,
answers in your language with a link to the full story, finds what is nearby, and builds a
walk on the page with a Google Maps walking-directions link. It answers only from the
stories: it never invents facts.

## Open Agentic Web

This is a conforming open agentic website (Worldwide Agentic Web MVP spec, profile 0.3):

- `agent-manifest.json` and `.well-known/nsdeploy.json`: public discovery files.
- `tlv_street_stories.hocon` (source) and `tlv_street_stories.network.json` (resolved,
  data-only network): one front agent, `street_stories_guide`.
- `runtime/`: the browser runtime from the agentify-website skill. The network runs in the
  visitor's browser with the visitor's own key (bring your own key; Otari by default).
- `site-actions.js`: the page's own functions as `website_*` tools: search stories, read a
  story, find nearby stories, list walking lines, and add, remove or replace walk stops.
- `bridge/`: other agent websites can run this network and use its public reads
  (search, read a story, nearby, walking lines) from any origin.

Network URL: `https://alonatau.github.io/tlv-street-stories/tlv_street_stories`

## Run locally

```shell
node path/to/agentify-website/scripts/serve_site.mjs . --port 8080
```

Then open http://localhost:8080/ and add your provider key under AI model settings.

## Tests

```shell
node --test "tests/*.test.mjs"
```

## Credits

Stories, research, walking lines and images: tlvstreets.com, used with the owner's
permission. The stories are in Hebrew; the guide translates them for the visitor.
