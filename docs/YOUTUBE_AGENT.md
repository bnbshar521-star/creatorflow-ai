# CreatorFlow YouTube Agent

## Purpose
The YouTube specialist is a chat-native skill in CreatorFlow. Select **YouTube channel manager / مدير قناة يوتيوب** from the specialist selector, or ask CreatorFlow to manage a YouTube channel and automatic routing should select it.

## Supported deliverables
- Channel niche, audience and positioning briefs.
- Original long-form and Shorts ideas.
- Full scripts, hooks, scene plans, storyboards and shot lists.
- Draft titles, descriptions, tags, chapters and thumbnail creative briefs.
- Publishing calendars and repeatable production checklists.
- Analytics interpretation when the user supplies actual analytics or a verified data connector is available.
- Comment reply drafts for human review.

## Safety and truthfulness
- The agent must not claim it has opened or accessed a YouTube account unless an authenticated integration confirms this.
- The agent must not claim it rendered a video, uploaded, scheduled, or replied to comments unless a connected service confirms the action.
- Publishing and sending replies require explicit human approval.
- Do not invent channel analytics, trends, copyright permissions, or performance guarantees.
- Flag music, footage, image, and likeness rights. Prefer original material.

## Not yet connected
This skill currently provides planning, writing, metadata and analysis workflows through the existing CreatorFlow chat model. Direct YouTube account access, analytics retrieval, uploads, scheduling, comment moderation, and video rendering are not enabled by this change. Those require separate OAuth consent, YouTube Data API configuration, secure token storage, and an approved video-rendering provider. No YouTube client secret or user token is stored in the frontend.

## Quick test prompts
1. "Create a 30-day YouTube content calendar for a beginner science channel."
2. "Write a 7-minute original video script about black holes with a storyboard and shot list."
3. "Prepare three title/description/thumbnail packages for this video idea."
4. "Analyze these YouTube Studio metrics: [paste real metrics]."
5. "Draft polite replies to these comments; do not publish them."
