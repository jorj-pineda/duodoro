# Onboarding

A newly signed-in user designs a pixel hero, picks a display name and username, and lands on Home.

## Sub-features

- `landing` shows the signed-out page with both sign-in providers.
- `onboard-save` stores the profile and opens Home.

## How to get to it (user POV)

- Open `/` signed out and choose `Continue with Google` or `Continue with Discord`.
- Open an invite link signed out, then sign in. See [duo room](./duo-room.md).

## Driving it with verify.mjs

Preconditions:

- The actor has not signed in during this run.

For actor `b`, use `b`, `Verify Beta` and `verify_beta`.

- **Landing.** Open the site signed out. Run `v act a goto /`, `v act a see button "Continue with Google"` and `v act a see button "Continue with Discord"`. Both buttons are visible.
- **Sign in.** Run `v signin a` and `v act a see heading "Design your hero"`. The hero form replaces the landing page.
- **Enter details.** Run `v act a fill textbox "Display name" "Verify Alpha"`, `v act a fill textbox Username verify_alpha` and `v act a shot onboarding-form`. The form shows both values.
- **Save.** Run `v act a click button "Ready to focus →"`, `v act a see button Focus` and `v act a shot onboarding-home`. Home greets `Verify Alpha`.
- **Confirm.** Run `v act a reload`, `v act a see button Focus` and `v sql "select display_name, username from public.profiles where username = 'verify_alpha'"`. Home returns without the form and one row matches.

## Gotchas

- `v signin` stands in for the provider buttons. Clicking them locally does not work, because no provider is configured.
- A user onboards once. For a second try, run `v down` and `v up`.
- The greeting changes with the hour. Assert the name, not `Good morning`.
