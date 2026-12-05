/**
 *
 * Reldens - Sender Unit Tests
 *
 */

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');
const ItemsServer = require('../../../lib/server');
const ItemsManager = require('../../../lib/manager');
const ItemBase = require('../../../lib/item/type/item-base');
const ItemsConst = require('../../../lib/constants');
const ItemsEvents = require('../../../lib/items-events');
const { TestHelpers } = require('../../utils/test-helpers');
const { BaseItemsFixtures } = require('../../fixtures/items/base-items');
const { MockOwner } = require('../../fixtures/mocks/mock-owner');
const { EventsManager } = require('@reldens/utils');

describe('Sender', () => {
    let owner;
    let messagesClient;
    let itemsServer;

    beforeEach(() => {
        owner = new MockOwner();
        messagesClient = TestHelpers.createMessagesClient();
        itemsServer = new ItemsServer({owner, client: messagesClient, eventsManager: new EventsManager()});
    });

    describe('item growth', () => {
        it('should send the item id, key, growth level and growth experience by default', () => {
            assert.deepStrictEqual(itemsServer.client.sendProperties[ItemsConst.ACTION_ITEM_GROWTH], {
                behavior: ItemsConst.BEHAVIOR_SEND,
                send: ['id', 'key', 'growthLevel', 'growthExperience']
            });
        });

        it('should send the item growth action once when the growth level up after event is fired', async () => {
            let sword = TestHelpers.createGrowingSword(itemsServer.manager);
            sword.growthLevel = 2;
            sword.growthExperience = 9;
            await sword.fireEvent(ItemsEvents.GROWTH_LEVEL_UP_AFTER, sword);
            assert.deepStrictEqual(messagesClient.sentMessages, [{
                act: ItemsConst.ACTION_ITEM_GROWTH,
                owner: owner.id,
                item: {
                    idx: sword.getInventoryId(),
                    id: sword.id,
                    key: sword.key,
                    growthLevel: 2,
                    growthExperience: 9
                },
                targetProps: {}
            }]);
        });

        it('should send the properties added to the item growth action', async () => {
            itemsServer.client.sendProperties[ItemsConst.ACTION_ITEM_GROWTH].send.push('customData');
            let sword = TestHelpers.createGrowingSword(itemsServer.manager);
            sword.growthLevel = 2;
            sword.growthExperience = 9;
            sword.customData = {modifiersDisplay: ['+15 atk'], growthLevel: 2};
            await itemsServer.client.sendItemGrowthData(sword);
            assert.deepStrictEqual(
                [...messagesClient.sentMessages].pop().item.customData,
                {modifiersDisplay: ['+15 atk'], growthLevel: 2}
            );
        });

        it('should send only the existent properties of an item that does not grow', async () => {
            let basicItem = new ItemBase({...BaseItemsFixtures.basicItem, manager: itemsServer.manager});
            await itemsServer.client.sendItemGrowthData(basicItem);
            assert.deepStrictEqual(
                [...messagesClient.sentMessages].pop().item,
                {idx: basicItem.getInventoryId(), id: basicItem.id, key: basicItem.key}
            );
        });

        it('should reject the item growth when the client fails to send it', async () => {
            let sendError = new Error('Client send failed.');
            messagesClient.send = async () => {
                throw sendError;
            };
            let sword = TestHelpers.createGrowingSword(itemsServer.manager);
            await assert.rejects(itemsServer.client.sendItemGrowthData(sword), sendError);
            assert.deepStrictEqual(messagesClient.sentMessages, []);
        });

        it('should not send the item growth without a client able to send it', async () => {
            let clientWithoutBroadcast = {send: async (message) => message};
            let serverWithoutBroadcast = new ItemsServer(
                {owner, client: clientWithoutBroadcast, eventsManager: new EventsManager()}
            );
            let sword = TestHelpers.createGrowingSword(serverWithoutBroadcast.manager);
            assert.strictEqual(await serverWithoutBroadcast.client.sendItemGrowthData(sword), false);
        });

        it('should not send the item growth of an item from another owner', async () => {
            let otherManager = new ItemsManager({owner: new MockOwner('other-owner'), eventsManager: new EventsManager()});
            let otherSword = TestHelpers.createGrowingSword(otherManager);
            assert.strictEqual(await itemsServer.client.sendItemGrowthData(otherSword), false);
            assert.deepStrictEqual(messagesClient.sentMessages, []);
        });
    });

    describe('target props', () => {
        it('should read the broadcast target properties for the broadcast and both behaviors', () => {
            itemsServer.client.sendTargetProps = {broadcast: ['sessionId'], send: []};
            let item = new ItemBase({...BaseItemsFixtures.basicItem, manager: itemsServer.manager});
            item.target = {sessionId: 'session-7'};
            assert.deepStrictEqual(
                [
                    itemsServer.client.getTargetProps(item, ItemsConst.BEHAVIOR_BROADCAST),
                    itemsServer.client.getTargetProps(item, ItemsConst.BEHAVIOR_BOTH),
                    itemsServer.client.getTargetProps(item, ItemsConst.BEHAVIOR_SEND)
                ],
                [{sessionId: 'session-7'}, {sessionId: 'session-7'}, {}]
            );
        });
    });
});
