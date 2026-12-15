# Issue Tracker — Wayfinding Operations

Canonical repository: `VK-butter/n8n-manager-folder` (public open-source repository on GitHub Issues).

> **Public Repository Privacy Rule**: Never post or commit private workflow names, internal hostnames/IPs, credentials, personal machine paths, or private instance data in issues, comments, PRs, or code.

## Labels

- `wayfinder:map` — Canonical Wayfinder map issue
- `wayfinder:research` — AFK research ticket (output linked as a Markdown report in `docs/research/`)
- `wayfinder:grilling` — HITL grilling / domain-modeling decision ticket
- `wayfinder:prototype` — HITL proof-of-concept prototype ticket
- `wayfinder:task` — Prerequisite setup or provisioning task ticket

## Operations (`gh` CLI + GitHub GraphQL)

All sub-issue and native blocking operations require the header:
`GraphQL-Features: sub_issues,issue_types`

When running GraphQL mutations or queries from PowerShell, pass JSON payloads via stdin (`--input -`) to avoid shell quoting issues.

### 1. Load the Map

```powershell
gh issue list -R VK-butter/n8n-manager-folder --label "wayfinder:map" --json number,title,url,state
gh issue view 1 -R VK-butter/n8n-manager-folder
```

### 2. Query Sub-Issues and Frontier

A **frontier** ticket is an open, unassigned child issue whose `blockedBy` issues are all `CLOSED`.

```powershell
$payload = @{
  query = '{
    repository(owner: "VK-butter", name: "n8n-manager-folder") {
      issue(number: 1) {
        id
        title
        subIssues(first: 50) {
          nodes {
            id
            number
            title
            url
            state
            labels(first: 10) { nodes { name } }
            assignees(first: 5) { nodes { login } }
            blockedBy(first: 20) { nodes { number title state } }
          }
        }
      }
    }
  }'
} | ConvertTo-Json -Compress

$payload | gh api graphql -H "GraphQL-Features: sub_issues,issue_types" --input -
```

### 3. Claim a Ticket

Assign the ticket before starting work so concurrent sessions skip it:

```powershell
gh issue edit <number> -R VK-butter/n8n-manager-folder --add-assignee @me
```

### 4. Attach a Sub-Issue and Wire Blocking Edges

```powershell
# Attach child issue to map
$sub = @{
  query = 'mutation($issueId: ID!, $subIssueId: ID!) { addSubIssue(input: { issueId: $issueId, subIssueId: $subIssueId }) { issue { number } subIssue { number } } }'
  variables = @{ issueId = "<MAP_NODE_ID>"; subIssueId = "<CHILD_NODE_ID>" }
} | ConvertTo-Json -Compress
$sub | gh api graphql -H "GraphQL-Features: sub_issues,issue_types" --input -

# Add blocking dependency (blockingIssueId must close before issueId is unblocked)
$blk = @{
  query = 'mutation($issueId: ID!, $blockingIssueId: ID!) { addBlockedBy(input: { issueId: $issueId, blockingIssueId: $blockingIssueId }) { issue { number } blockingIssue { number } } }'
  variables = @{ issueId = "<BLOCKED_NODE_ID>"; blockingIssueId = "<BLOCKER_NODE_ID>" }
} | ConvertTo-Json -Compress
$blk | gh api graphql -H "GraphQL-Features: sub_issues,issue_types" --input -
```

### 5. Resolve a Ticket

1. Post the final answer (and links to any created docs/ADRs/prototypes) as an issue comment:
   ```powershell
   gh issue comment <number> -R VK-butter/n8n-manager-folder --body-file <comment-file.md>
   ```
2. Close the issue:
   ```powershell
   gh issue close <number> -R VK-butter/n8n-manager-folder --reason completed
   ```
3. Append a single index line under `## Decisions so far` on the Map issue (`- [<Ticket Title>](<url>) — <one-line gist>`), and graduate or prune any affected items under `## Not yet specified` or `## Out of scope`.
