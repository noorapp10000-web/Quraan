---
name: Frontend/API hosting split
description: Durable deployment constraint for the static Quran frontend and Replit export API.
---

The static frontend may be hosted separately from the Replit export API, but every frontend origin must be present in the API's production CORS setting. Updating a production environment variable does not change the live Replit process until the API is published again.

**Why:** Moving the frontend to a new host initially left the page reachable while browser preflight requests were rejected by the still-running API configuration.

**How to apply:** After changing the frontend hostname, add both the canonical and any alternate production origins to CORS, republish the API, then verify an OPTIONS request and a real export from the new origin.