# AGENTS.md

Guidance for AI agents and contributors working in this repository.

## UI components

`app/components/ui/` holds components from [shadcn/ui](https://ui.shadcn.com/),
which is the intended component library for this project. These are installed
via the shadcn CLI and are owned/editable in-repo.

- **Reuse these components.** When you need an input, label, button, card, etc.,
  import from `~/components/ui/*` rather than hand-rolling raw elements or local
  styled wrappers (e.g. don't reintroduce a one-off `StyledInput`).
- **Need a component that isn't here yet?** Add it with the shadcn CLI
  (`bunx shadcn@latest add <component>`) so it matches the library's styling and
  conventions, instead of writing a bespoke equivalent.
- Raw elements are acceptable only where no shadcn component exists for them
  (e.g. `<input type="checkbox">`, hidden inputs, `<select>`).
