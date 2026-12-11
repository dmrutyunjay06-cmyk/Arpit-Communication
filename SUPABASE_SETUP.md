# Arpit Communication — Supabase + Auth0 setup

The public website is hosted on Cloudflare Pages at https://arpit-communication.pages.dev/. It is a static HTML/CSS/JavaScript site; customer authentication and data are handled by Auth0 and Supabase.

## Architecture
- Auth0: customer sign-in and account identity.
- Supabase Postgres: service requests and document metadata.
- Supabase Storage: private customer documents.
- Supabase Row Level Security (RLS): customer isolation and admin permissions.
- Cloudflare Pages: serves the public website from the repository's configured deployment source.

## 1. Create Supabase project
Create a project at https://supabase.com/dashboard. In Project Settings → API, copy the Project URL and Publishable key (or legacy anon key). The project URL and publishable key you supplied have already been added to `auth0-client.js` on the `main` branch.

These are public browser configuration values. Never put a Supabase secret/service-role key in this repository or browser.

## 2. Connect Auth0 as a third-party provider
In Supabase Authentication → Third-Party Auth, add Auth0 and enter this issuer:
https://dev-ge3kqtml77xmhrw3.us.auth0.com/

Use the tenant/client integration fields requested by the Supabase dashboard. The Auth0 application is a Single Page Application using Authorization Code Flow with PKCE.

In Auth0, add these URLs:
- Allowed Callback URL: https://arpit-communication.pages.dev/
- Allowed Logout URL: https://arpit-communication.pages.dev/
- Allowed Web Origin: https://arpit-communication.pages.dev

Do not add a client secret to the website.

## 3. Add Auth0 ID-token claims
Create an Auth0 Post Login Action and add it to the Login flow. Supabase requires the literal role claim with value authenticated in the ID token. Also add the namespaced roles claim used by admin policies.

Example:
~~~js
exports.onExecutePostLogin = async (event, api) => {
  api.idToken.setCustomClaim("role", "authenticated");
  const roles = event.authorization?.roles || [];
  api.idToken.setCustomClaim("https://arpit-communication.app/roles", roles);
};
~~~

Assign the Auth0 admin role only to the shop owner's account. Do not give this role to customers. The role is checked by database policies, not just by hiding a button.

## 4. Create database and private bucket
Open Supabase SQL Editor and run `supabase/schema.sql` first. Then run `supabase/feature-setup.sql`. The first file creates the orders and documents tables, RLS policies, and a private customer-documents bucket. The second creates reviews and announcements tables and their policies. If these scripts have not been run successfully, the matching website features will not work.

Do not make the bucket public.

## 5. Test before launch
1. Sign in with a test customer account.
2. Submit a harmless test service request and sample PDF.
3. Confirm the customer sees only their own orders and files.
4. Sign in as the shop owner and confirm the admin dashboard can view all orders, download files and update statuses.
5. Confirm a normal customer cannot update order status or access another customer's files.
6. Test mobile layout and every service card.

Do not ask customers to upload Aadhaar, bank, identity or other sensitive documents until these access tests pass. Explain why each document is needed, restrict staff access, and delete files when no longer required.

## 6. Publish
Review the pull request, then merge it when ready. Cloudflare Pages must be connected to the correct GitHub repository and configured to deploy the intended branch (normally `main`). A successful GitHub commit alone does not prove that Cloudflare has deployed it.

## 7. SEO
The canonical URL, `robots.txt` and `sitemap.xml` use `https://arpit-communication.pages.dev/`. If the live domain changes, update all three together, then add the live domain to Google Search Console and submit `/sitemap.xml`.
