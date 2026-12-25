import { expect, test } from "bun:test";
import { ownerApproves } from "./land";

const owner = "the-owner";
const approval = { state: "APPROVED", author: { login: owner }, commit: { oid: "head" } };
const outside = { author: { login: "contributor" }, headRefOid: "head", reviews: [] };

test("the owner's own PR needs no second approval", () => {
  expect(ownerApproves({ ...outside, author: { login: owner } }, owner)).toBe(true);
});

test("a contributor's PR holds until the owner approves its current head", () => {
  expect(ownerApproves(outside, owner)).toBe(false);
  expect(ownerApproves({ ...outside, reviews: [approval] }, owner)).toBe(true);
});

test("an approval of an older head does not count", () => {
  expect(ownerApproves({ ...outside, reviews: [{ ...approval, commit: { oid: "older" } }] }, owner)).toBe(false);
});

test("a comment, a dismissed approval or someone else's approval does not count", () => {
  expect(ownerApproves({ ...outside, reviews: [{ ...approval, state: "COMMENTED" }] }, owner)).toBe(false);
  expect(ownerApproves({ ...outside, reviews: [{ ...approval, state: "DISMISSED" }] }, owner)).toBe(false);
  expect(ownerApproves({ ...outside, reviews: [{ ...approval, author: { login: "a-bot" } }] }, owner)).toBe(false);
});

test("an unknown author, head or owner holds the gate", () => {
  expect(ownerApproves({ headRefOid: "head", reviews: [] }, owner)).toBe(false);
  expect(ownerApproves({ author: { login: "contributor" }, reviews: [{ state: "APPROVED", author: { login: owner } }] }, owner)).toBe(false);
  expect(ownerApproves(outside, undefined)).toBe(false);
});
