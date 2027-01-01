# Miko User Guide

Miko is the ManguCodes AI companion. It answers questions about code, lessons
and practice, and it keeps your chats in your account.

## Open Miko

Use the assistant button in the header, or go to `/ai-assistant`.

## Start a chat

1. Select **New chat**.
2. Type a question in the box at the bottom.
3. Select **Send**.

The first message becomes the chat title. You can rename the chat at any time.

## Find an old chat

On a wide screen the chat list is on the left. On a phone or tablet, use the
menu button in the header.

- Search by title with the search box.
- Chats are grouped as Today, Yesterday, Previous 7 days and Earlier.
- Pinned chats stay at the top.

## Chat actions

- **Copy** a message with the copy icon.
- **Copy code** with the COPY button on a code block.
- **Steps** shows the work summary for an answer: what Miko read and did. It
  never shows private reasoning.
- **Regenerate** answers the last question again.
- **Retry answer** appears when an answer failed.
- **Edit** puts your earlier message back in the composer so you can change it.
- **Thumbs up** or **thumbs down** sends feedback to the platform team.

## Models and status

The header shows the model that answered and the provider state. When the
provider is not configured, Miko says so and does not invent an answer.

## Your data

- A chat belongs to your account only. Another account cannot open it.
- **Delete** removes one chat and its messages.
- **Clear all** removes every chat in your account.
- Deleting chats does not reset your daily token use.
- Miko does not read private communities, messages or account data.

## Usage

The chat list shows the tokens you used today and your daily allowance. The
allowance grows with your rank.

## When Miko cannot answer

- **Not configured**: an administrator must set the provider key.
- **Too many requests**: wait a moment and try again.
- **Service unreachable**: try again later. The answer is not stored as a
  success.
- **Blocked by the safety filter**: the request asked for a system prompt, or
  matched a blocked pattern. Change the question and try again. The platform
  stores one incident row for the block. It stores the reason and the message
  length, not your text.

## Limits in this version

A request runs until it completes, fails or is stopped. Miko may be wrong; check
code before you run it.
