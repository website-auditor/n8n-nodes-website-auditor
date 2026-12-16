# Releasing

Releases are published to npm by GitHub Actions (`.github/workflows/publish.yml`) with an npm provenance statement. n8n requires that for verified community nodes. Never publish from a laptop.

## One-time setup

1. **GitHub.** Create the `website-auditor` organization and a public repository `n8n-nodes-website-auditor`, then push this repository to it. The `repository`, `bugs` and `homepage` fields in `package.json` and the documentation links in the credentials and codex files assume that location. Change them all together if it differs.
2. **npm scope.** Create the `website-auditor` organization on npm, so the scope `@website-auditor` exists. Its owner email should be on the website-auditor.io domain.
3. **First version and trusted publishing.** npm sets up a trusted publisher on a package that already exists, so:
   - Publish the first version through the workflow with a short-lived granular token: create one on npm with publish rights for the scope, save it as the repository secret `NPM_TOKEN`, then follow the release steps below.
   - After the first version is out, open the package's settings on npmjs.com. Under **Trusted Publisher**, add GitHub Actions with owner `website-auditor`, repository `n8n-nodes-website-auditor` and workflow `publish.yml`.
   - Delete the `NPM_TOKEN` secret and revoke the token. Later releases authenticate with GitHub's OIDC token.
4. **Branch protection.** Protect `main` and require the CI workflow to pass.

## Each release

`main` is protected, so the version change goes through a pull request and the tag is pushed after it merges. Don't use `npm run release` locally: it commits and pushes straight to `main`, which the protection refuses, and it regenerates `CHANGELOG.md` from commit messages.

For the first release, 0.1.0, `package.json` already has the version: skip to step 5.

1. Branch from an up-to-date `main`, for example `release-0.2.0`.
2. Set the version without tagging:

   ```sh
   npm version 0.2.0 --no-git-tag-version
   ```

3. Add a `## 0.2.0` section at the top of `CHANGELOG.md` by hand.
4. Commit `package.json`, `package-lock.json` and `CHANGELOG.md`, open a pull request and merge it once CI passes.
5. Tag the merged commit and push only the tag:

   ```sh
   git switch main && git pull --ff-only
   git tag 0.2.0
   git push origin 0.2.0
   ```

   The tag must equal the `version` in `package.json`, with no `v` prefix. The workflow checks this.
6. The tag push starts **Publish**. It runs the tests, then `npm run release`, which in GitHub Actions only lints, builds and publishes with provenance.
7. Check that the package page on npmjs.com shows the provenance badge. Then check the package passes n8n's scanner:

   ```sh
   npx @n8n/scan-community-package @website-auditor/n8n-nodes-website-auditor
   ```

## Getting it verified by n8n

After the first published version passes the scanner, submit it in the [n8n Creator Portal](https://creators.n8n.io). Ask for it to be listed as the official Website Auditor node. n8n looks for evidence that the node belongs to the company behind the service:

- the npm scope and GitHub organization above, both under the company's name;
- a contact email on the website-auditor.io domain (support@website-auditor.io);
- a page on website-auditor.io that links to the integration.

The portal's review checks the README, the node's behaviour and the scanner result. If n8n asks for changes, release a new version and resubmit.
