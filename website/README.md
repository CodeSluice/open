# CodeSluice — developer docs site

Astro docs site for the CodeSluice developer ecosystem (CLI, MCP, VS Code, gateway API).

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static output in dist/
```

Developer docs only. Marketing, pricing, legal and the product UI live in the private
product frontend; the gate engine, detector catalog and backend are proprietary.

The vendored Ink & Paper design system under `vendor/ink-paper/` is first-party
proprietary software with its own [LICENSE](vendor/ink-paper/LICENSE); it is excluded
from the repository's MIT grant and is not offered for reuse by third parties.
