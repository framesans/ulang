<!-- Explains optional manual Access branding without changing authentication or protected resources. -->
# Cloudflare Access branding for Ulang

This guide prepares basic branding only. No Cloudflare settings, policies, resources, secrets or authentication code were changed for this phase.

## Recommended appearance

| Setting | Value |
| --- | --- |
| Organization display name | Ulang |
| Application display name | Ulang |
| Background | `#F7F6F0` |
| Header | Welcome back to Ulang. |
| Footer | Learn. Repeat. Remember. |
| Logo | `src/frontend/assets/brand/cloudflare-login.png` (896 × 272, transparent) |

The login image is an original vector wordmark rendered to PNG. Its source is `wordmark.svg`; the small symbol source is `stacked-u.svg`. No font installation is needed to render these outlined assets. Use the dark variant only on a dark background.

## Host only the branding image publicly

The logo must load before sign-in. Copy **only** `cloudflare-login.png` to an existing public static HTTPS host you control, outside the protected Ulang application. For example, use a dedicated public branding directory on your organization's static website, with a URL such as `https://static.example.org/ulang/cloudflare-login.png`. This is a placeholder, not a configured resource.

Verify the URL in a private browser window: it should return the PNG directly with `Content-Type: image/png`, no login, cookies, signed URL or redirect to Access. Use a versioned filename when replacing it to avoid stale caches. Check Cloudflare's preview for image sizing.

Do not make any Worker route public, add an Access bypass policy, expose the application’s asset directory or upload secrets to host this image. The application's own assets remain authenticated. Hosting and dashboard changes are manual future work.

## Configure basic branding manually

1. Record your existing branding values so you can restore them.
2. Open **Zero Trust → Reusable components → Custom pages → Access login page → Manage**.
3. Set the organization display name, logo URL, background, header and footer using the table above. Inspect the preview, then save only when satisfied.
4. If desired, change only the existing application's **display name** to Ulang. Leave its application ID, audience, domain, policies and destinations unchanged.

Basic organization branding applies to all Access applications in that organization, so review that impact first. These steps follow the [Cloudflare Access login-page guide](https://developers.cloudflare.com/cloudflare-one/reusable-components/custom-pages/access-login-page/).

## Free-plan scope

Use the basic name/logo/color/header/footer controls. Full HTML/Liquid Access page templates require Pay-as-you-go or Enterprise and are unavailable on Free. This implementation supplies no replacement sign-in or OTP form. See [Cloudflare's custom-page plan requirements](https://developers.cloudflare.com/cloudflare-one/reusable-components/custom-pages/access-custom-pages/).

## Verify after saving

- Open the protected application in a private window on desktop and a phone; confirm the logo loads before authentication and text remains readable.
- Complete the normal Cloudflare login with an allowed account. Check Today, Decks, `/study`, and a deep link.
- Confirm disallowed users remain denied; do not alter a policy to make this test pass.
- Check another Access application in the organization for unintended branding changes.
- Keep an already signed-in study tab open during testing. Return to it and confirm its normal retry/session behavior still works.

Documentation checked against Cloudflare's guides on 24 December 2026. Dashboard labels and plan availability can change.
