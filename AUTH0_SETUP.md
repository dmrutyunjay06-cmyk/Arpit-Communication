# Arpit Communication – Auth0 and Cloudflare setup

The feature branch adds Auth0 login, service requests, private document storage, customer order history, admin order status controls, a welcome popup and basic technical SEO. It is not production-ready until the account-side setup below is completed and tested.

## Auth0 application

The frontend is configured with the public SPA values supplied by the owner:
- Domain: `dev-ge3kqtml77xmhrw3.us.auth0.com`
- Client ID: `bietpG3tFYtpKNSaOAaXEIXKdZlJOSK0`
- API audience expected by the frontend: `https://arpit-communication-api`

In Auth0, create/use a **Single Page Application** and set:
- Allowed Callback URLs: `https://arpit-communication.pages.dev/`
- Allowed Logout URLs: `https://arpit-communication.pages.dev/`
- Allowed Web Origins: `https://arpit-communication.pages.dev`
- Add the local development origin only if you will test locally.

Create an Auth0 API with identifier exactly `https://arpit-communication-api` and RS256 signing. Enable the API for the SPA. Use Authorization Code Flow with PKCE. No client secret belongs in the browser or repository.

## Admin role claim

Create an Auth0 Action in the Login flow that adds a namespaced role claim to access tokens. Example (adapt role source to your Auth0 authorization setup):

```js
exports.onExecutePostLogin = async (event, api) => {
  const roles = event.authorization?.roles || [];
  api.accessToken.setCustomClaim("https://arpit-communication.app/roles", roles);
};
```

Assign the `admin` role only to the shop owner's Auth0 account. Regular customer accounts must not receive it. The Cloudflare API checks this claim on the server; hiding admin buttons in the browser is not the security boundary.

## Cloudflare Pages settings

Create a D1 database named `arpit-communication-db` and an R2 bucket named `arpit-communication-documents`. Bind them to the Pages project with exact binding names:
- D1 binding: `DB`
- R2 binding: `DOCUMENTS`

Update `wrangler.toml` with the actual D1 database ID. Run `schema.sql` against D1 (for example, `wrangler d1 execute arpit-communication-db --remote --file=schema.sql`).

Add these Pages environment variables for Production (and Preview if required):
- `AUTH0_DOMAIN` = `dev-ge3kqtml77xmhrw3.us.auth0.com`
- `AUTH0_AUDIENCE` = `https://arpit-communication-api`
- `AUTH0_ROLES_CLAIM` = `https://arpit-communication.app/roles`

Do not create or commit Auth0 client secrets, Cloudflare API tokens, service credentials, or uploaded customer documents.

## Test checklist before launch

1. Sign up a test customer; log in and log out.
2. Submit a service request and attach a harmless sample PDF.
3. Verify that customer A cannot read customer B's orders or files.
4. Verify that a normal customer receives HTTP 403 from admin order endpoints.
5. Assign the admin role to the shop owner's Auth0 account and verify status updates and document downloads.
6. Test file size/type validation, mobile layout, welcome popup, and all service cards.
7. Only after these tests, advertise document uploads. Explain document purpose and retention to customers and delete files when no longer needed.

## SEO follow-up

The site now has a canonical URL, crawler directive and sitemap. Verify the production domain in Google Search Console, submit `/sitemap.xml`, inspect indexing, and ensure the production site serves valid metadata. Local ranking also benefits from consistent public shop name, address, phone and opening hours across business listings.
