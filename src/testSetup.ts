import { setOnboardingRequired } from './onboarding.ts'

// Before each test file: the address is the Pictures page's, unless a test goes elsewhere.
if (typeof window !== 'undefined') window.history.replaceState(null, '', '/pictures')
// Pages are tested as they are once set-up is done; onboarding.test.tsx turns set-up back on.
setOnboardingRequired(false)
