# Notes for Claude Code sessions

## Maintainer documents are kept elsewhere

The release runbook is in the private website-auditor-api repository, in
`docs/n8n/`. Read it there before a release, and write new maintainer
documents there. When a change here changes what it says, update it in the
same piece of work.

## Clean up breadcrumbs in every review

Every review round, in any repo, also looks for breadcrumbs: anything the
public can read that was written for us.

- **Where to look:** pages, scripts, styles and images as a visitor receives
  them; files inside an app or a published package; source maps; everything in
  a public repo, including PR text and commit messages.
- **What counts:** internal notes and runbooks, ticket and finding numbers,
  internal file paths, setting and table names, security reports, personal
  email addresses, and code comments sent to visitors.
- **What stays:** licence notices, plugin headers, translator notes, lint and
  build directives; ordinary comments and names in source meant to be read (a
  public repo, the WordPress plugin); CLAUDE.md itself, checked like any file.
- **How:** keep comments in the source and take them out in the build. Move
  internal documents to a private repo.
- **When:** one the change adds is fixed before it merges. One that was already
  there is cleaned up too, in a pull request of its own if it is large. Until
  then it is no finding against this one: tell the user and the next round.
  Never rewrite a shared branch's history for it; squash-merge a branch whose
  own commit messages hold one, under a clean message.
- **A secret, committed anywhere, merged or not:** stop and tell the user, so
  it can be replaced. The same for a weakness that is public or deployed.
  Taking the note away doesn't make either safe again.
- **In a public repo's PR,** whatever other rules say: give the number of review
  rounds and any ordinary finding left unfixed, with why. Tell only the user
  about security findings, whichever review found them, what a removed note
  gave away, and which breadcrumbs are left for later.
