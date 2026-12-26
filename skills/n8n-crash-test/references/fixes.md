# Fixes by problem code

The code is the word in brackets after each problem title. Examples use placeholder names.

**Contents:** [Being told](#being-told-about-failures) · [Retries](#retries) · [Data](#empty-blank-and-repeated-data) · [Webhooks](#webhooks) · [AI](#ai-steps) · [Waiting](#waiting-for-people) · [Links and connections](#links-and-connections) · [Settings and the rest](#settings-and-the-rest)

## Connections in one minute

`connections` is keyed by step **name**. `main` is a list of outputs, and each output is a list of targets:

```json
"Send Email": { "main": [ [ {"node": "Next Step", "type": "main", "index": 0} ], [ {"node": "Tell Team", "type": "main", "index": 0} ] ] }
```

The first list is output 0, the second is output 1. On an IF step, 0 is true and 1 is false. To put a step in the middle of a line, point the old source at the new step and the new step at the old target.

New steps need a unique `id` (a UUID), a unique `name`, a `position` that doesn't cover another step, a `type` and a `typeVersion`. Copy the `typeVersion` from the same kind of step elsewhere in the workflow when there is one.

## Being told about failures

### noAlarm
```json
"settings": { "errorWorkflow": "REPLACE_WITH_ERROR_WORKFLOW_ID" }
```
Keep the other settings. The id belongs to a second workflow that starts with an `n8n-nodes-base.errorTrigger` step and sends a message. Offer to write that one if they have none. It should use a different channel from the workflows it watches, or it goes quiet at the same moment they do.

### ignoredError
The step has `onError: "continueRegularOutput"` (or the old `continueOnFail: true`). Change it to:
```json
"onError": "continueErrorOutput"
```
Remove `continueOnFail`, then connect the step's last output to something that tells a person. Both halves are needed. With only the first one, failures vanish. For most steps the error output is output 1. Steps that already have several outputs, such as Switch, get it after their normal ones.

### deadErrorPath
The error output exists but leads nowhere. Connect it as above.

## Retries

### noRetry
```json
"retryOnFail": true, "maxTries": 3, "waitBetweenTries": 2000
```
These sit on the step, next to `parameters`. The `retries` command handles steps that only read. Leave steps that send, charge or create unless the app ignores repeats, for example because an idempotency key is sent.

## Empty, blank and repeated data

### emptyStops
```json
"alwaysOutputData": true
```
This makes an empty search pass on one empty item, so an IF step must follow it. On its own it turns the problem into `emptyPasses`.

### emptyPasses, noBlankCheck
Add an IF step that checks a field that is always there when the data is good:
```json
{ "type": "n8n-nodes-base.if", "typeVersion": 2.2, "parameters": { "conditions": {
  "options": { "caseSensitive": true, "leftValue": "", "typeValidation": "loose" }, "combinator": "and",
  "conditions": [ { "id": "UNIQUE", "leftValue": "={{ $json.id }}", "rightValue": "", "operator": { "type": "string", "operation": "notEmpty", "singleValue": true } } ] } } }
```
Webhook data sits under `$json.body`. Ask, or say, what the false side should do. A false side that leads nowhere is a quiet stop again, so at least send a message. If the webhook uses `responseNode`, that side needs its own reply step too.

### noDedupe
Put this right after the trigger:
```json
{ "type": "n8n-nodes-base.removeDuplicates", "typeVersion": 2, "parameters": {
  "operation": "removeItemsSeenInPreviousExecutions", "logic": "removeItemsWithAlreadySeenKeyValues",
  "dedupeValue": "={{ $json.body.id }}", "options": {} } }
```
Use the id that the sending app gives the event. A name or an email would drop a customer's second, real order. The value is remembered as soon as it passes, so if a later step fails, sending the event again won't run it. Tell the person.

If the webhook's `responseMode` is `responseNode`, a dropped repeat never reaches the reply step. The sending app gets no answer and sends it again. Put the reply step before Remove Duplicates, or set `responseMode` to `onReceived`.

## Webhooks

### openWebhook
```json
"parameters": { "authentication": "headerAuth" },
"credentials": { "httpHeaderAuth": { "id": "REPLACE_WITH_CREDENTIAL_ID", "name": "Webhook key" } }
```
The app that calls the webhook must send the same header, so this stops real calls until both sides are set up. Many apps, such as Stripe, Slack and Shopify, can't send a chosen header. Check their signature in a Code step instead, or ask the app if the event is real. A public form on a website is meant to be open, so say that rather than forcing a key on it.

### noResponder
`responseMode` is `responseNode`, but no "Respond to Webhook" step follows. Add one on every path that can end, including the error paths, or set `responseMode` to `onReceived`.

### unusedResponder
Set `responseMode` on the webhook to `responseNode`.

## AI steps

### aiBreaks
A Code step runs `JSON.parse` on the AI's answer. Best fix: on the AI step set `hasOutputParser: true`, connect an `@n8n/n8n-nodes-langchain.outputParserStructured` step through `ai_outputParser`, and read `$json.output`. Smaller fix: wrap the parse in `try`/`catch` and send failures somewhere a person sees. A `catch` that returns an empty object hides the problem.

### aiNoRepair
On the structured output parser set `"autoFix": true` and connect a chat model to the parser through `ai_languageModel`. Without the model it can't run. The same model step can feed both the parser and the agent.

### noModel
Connect a chat model step to the AI step through `ai_languageModel`. The person chooses the model and the credential.

## Waiting for people

### waitsForever
Inside the step's `parameters.options`:
```json
"limitWaitTime": { "values": { "limitType": "afterTimeInterval", "resumeAmount": 48, "resumeUnit": "hours" } }
```
On a plain Wait step, use `"limitWaitTime": true` with `limitType`, `resumeAmount` and `resumeUnit` directly in `parameters`. When time runs out the workflow carries on without an answer. Check that "no answer" is not treated as "no", for example by declining a customer.

## Links and connections

### missingRef
An expression names a step that doesn't exist, usually because it was renamed. Find the step that now gives that data and use its name. If it isn't clear which one, ask.

### earlyRef
The step it names isn't on the way there. Often fine when both come from one trigger and the other branch always runs first, so check the order. Otherwise connect them in order, or test `$('Name').isExecuted` first.

### loop
Connect the last step inside the loop back to the Loop Over Items step, input 0. From version 3, output 0 is "done" and output 1 is "loop".

### merge
Connect the second input, or remove the step if there is nothing to join.

### orphan
Ask whether the steps are unfinished or leftovers. Don't delete them on your own.

### noTrigger
Ask what should start it. It is fine if the file is only a part copied from a bigger workflow.

## Settings and the rest

### secret
Take the key out of the parameters and use a credential of the right type. The key must also be cancelled in the app it belongs to.

### sql
Write `$1`, `$2` in the query and pass the values separately:
```json
"query": "SELECT * FROM orders WHERE id = $1", "options": { "queryReplacement": "={{ [$json.id] }}" }
```
Table and column names can't be passed this way.

### placeholder
A blank such as `REPLACE_WITH_…` that the person fills in. List them. Don't guess.

### noHistory
`"settings": { "saveDataErrorExecution": "all" }`

### timezone
`"settings": { "timezone": "Europe/Berlin" }`, using the person's own timezone. Ask, or leave it and say so.

### oldNode, community, names
Nothing is broken. Mention them last. If you rename a step, change its name in `connections` and in every expression that uses it.
