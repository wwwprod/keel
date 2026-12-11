/**
 * What the product actually offers outside the assistant, configured per project. The reviewer
 * gets these so it can tell a true answer from an invented one (for example, a "settings page"
 * that does not exist). Keep this list short and factual.
 */
export const PRODUCT_FACTS = [
  'Signed-in customers see their orders, tracking and subscriptions on /account. That page is read-only: there are no buttons to skip, pause or cancel a subscription, cancel an order or change an address.',
  'Order and subscription changes the assistant cannot make itself go to the support team through escalate_to_human; the team replies by email.',
  'Returns can be started by the assistant (start_return) or by emailing help@aldercoffee.co.',
];
