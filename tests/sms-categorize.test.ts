/** Payee name to category (lib/sms/categorize.ts). Run: npx tsx --test tests/sms-categorize.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPayee, suggestCategory } from '../lib/sms/categorize';
import { categoryFor, rememberPayeeCategory } from '../lib/sms/storeCore';

test('the payees from the phone are food', () => {
  assert.equal(classifyPayee('Atithi Wage'), 'food');
  assert.equal(classifyPayee('Gupta Pani'), 'food');
  assert.equal(classifyPayee('Yadav Pan'), 'food');
  assert.equal(classifyPayee('YADAV PAN SHOP'), 'food');
});

test('transliterated and partial names', () => {
  assert.equal(classifyPayee('Sai Vadapav Centre'), 'food');
  assert.equal(classifyPayee('Shree Wada Pav'), 'food');
  assert.equal(classifyPayee('Gupta Panipuri'), 'food');
  assert.equal(classifyPayee('New Kirana Stores'), 'food');
  assert.equal(classifyPayee('Hotel Annapurna'), 'food');
  assert.equal(classifyPayee('sharma.chai@okicici'), 'food');
});

test('other categories', () => {
  assert.equal(classifyPayee('Om Medical'), 'Medical');
  assert.equal(classifyPayee('Apollo Pharmacy'), 'Medical');
  assert.equal(classifyPayee('Shivneri Travels'), 'travel');
  assert.equal(classifyPayee('Bharat Petroleum Pump'), 'travel');
  assert.equal(classifyPayee('MSEB Electricity'), 'utilities');
  assert.equal(classifyPayee('Raj Fashion'), 'Shopping');
  assert.equal(classifyPayee('Sharma Hardware'), 'home');
});

test('short keywords match whole words only', () => {
  assert.equal(classifyPayee('Pankaj Kumar'), null);
  assert.equal(classifyPayee('Panchal Traders'), null);
  assert.equal(classifyPayee('Vikas Patil'), null);
});

test('unknown or missing payee stays uncategorized; ATM is Cash', () => {
  assert.equal(classifyPayee('Rahul Deshmukh'), null);
  assert.equal(classifyPayee(null), null);
  assert.equal(suggestCategory(null, 'atm'), 'Cash');
  assert.equal(categoryFor({}, { payee: 'Rahul Deshmukh', suggestedCategory: null }), 'other');
});

test('categoryFor classifies old suggestions that have no stored hint, and the user choice wins', () => {
  assert.equal(categoryFor({}, { payee: 'Gupta Pani', suggestedCategory: null }), 'food');
  const map = rememberPayeeCategory({}, 'Gupta Pani', 'Treats');
  assert.equal(categoryFor(map, { payee: 'gupta pani', suggestedCategory: 'food' }), 'Treats');
});

test('false positives found in review stay uncategorized', () => {
  assert.equal(classifyPayee('Shantilesh Kale'), null);
  assert.equal(classifyPayee('Automobile Garage'), null);
  assert.equal(classifyPayee('Puri Hardeep'), null);
  assert.equal(classifyPayee('Vi Sharma'), null);
  assert.equal(classifyPayee('Bar Council Sanjay'), null);
  assert.equal(classifyPayee('Apollo Tyres'), null);
  assert.equal(classifyPayee('Gupta VadaPav Centre'), 'food');
});
