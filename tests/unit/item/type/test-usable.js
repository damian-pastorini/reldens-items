/**
 *
 * Reldens - Usable Unit Tests
 *
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const Usable = require('../../../../lib/item/type/usable');
const ItemsManager = require('../../../../lib/manager');
const ItemsConst = require('../../../../lib/constants');
const ItemsEvents = require('../../../../lib/items-events');
const { TestHelpers } = require('../../../utils/test-helpers');
const { UsableItemsFixtures } = require('../../../fixtures/items/usable-items');
const { MockOwner } = require('../../../fixtures/mocks/mock-owner');
const { Logger } = require('@reldens/utils');

describe('Usable', () => {
    let mockOwner;
    let manager;

    beforeEach(() => {
        mockOwner = new MockOwner();
        manager = new ItemsManager({owner: mockOwner});
        TestHelpers.clearEventListeners();
    });

    afterEach(() => {
        TestHelpers.clearEventListeners();
    });

    describe('Constructor', () => {
        it('should initialize as usable type', () => {
            let itemData = {...UsableItemsFixtures.healthPotion, manager: manager};
            let item = new Usable(itemData);
            assert.strictEqual(item.type, ItemsConst.TYPES.USABLE);
            assert.strictEqual(item.canUse, true);
            assert.strictEqual(item.uses, 1);
            assert.strictEqual(item.currentUses, 1);
        });

        it('should initialize with custom uses', () => {
            let itemData = {...UsableItemsFixtures.limitedUseItem, manager: manager, uses: 3};
            let item = new Usable(itemData);
            assert.strictEqual(item.uses, 3);
            assert.strictEqual(item.currentUses, 3);
        });
    });

    describe('use', () => {
        it('should return false when canUse is false', async () => {
            let itemData = {...UsableItemsFixtures.healthPotion, manager: manager};
            let item = new Usable(itemData);
            item.canUse = false;
            let result = await item.use(mockOwner);
            assert.strictEqual(result, false);
        });

        it('should return false when no uses remaining', async () => {
            let itemData = {...UsableItemsFixtures.healthPotion, manager: manager};
            let item = new Usable(itemData);
            item.currentUses = 0;
            let result = await item.use(mockOwner);
            assert.strictEqual(result, false);
        });

        it('should set target when provided', async () => {
            let itemData = {...UsableItemsFixtures.simpleUsable, manager: manager};
            let item = new Usable(itemData);
            await item.use(mockOwner);
            assert.strictEqual(item.target, mockOwner);
        });

        it('should decrease currentUses', async () => {
            let itemData = {...UsableItemsFixtures.simpleUsable, manager: manager, uses: 3};
            let item = new Usable(itemData);
            item.removeAfterUse = false;
            await item.use(mockOwner);
            assert.strictEqual(item.currentUses, 2);
        });

        it('should keep the use and exec time outs of the item props and run at once without exec time out', async () => {
            let applyCalled = 0;
            let mockModifiers = {mod1: {apply: () => { applyCalled++; }}};
            let timedItem = new Usable({
                ...UsableItemsFixtures.healthPotion,
                manager: manager,
                useTimeOut: 5000,
                execTimeOut: 4000
            });
            let nullTimeOutItem = new Usable({
                ...UsableItemsFixtures.healthPotion,
                manager: manager,
                modifiers: mockModifiers,
                useTimeOut: null,
                execTimeOut: null
            });
            nullTimeOutItem.removeAfterUse = false;
            await nullTimeOutItem.use(mockOwner);
            assert.deepStrictEqual(
                [timedItem.useTimeOut, timedItem.execTimeOut, applyCalled, nullTimeOutItem.canUse],
                [5000, 4000, 1, true]
            );
        });

        it('should apply the modifiers once for two uses of the last use started in the same tick', async () => {
            let applyCalled = 0;
            let mockModifiers = {mod1: {apply: () => { applyCalled++; }}};
            let itemData = {...UsableItemsFixtures.healthPotion, manager: manager, modifiers: mockModifiers};
            let item = new Usable(itemData);
            item.removeAfterUse = false;
            let results = await Promise.all([item.use(mockOwner), item.use(mockOwner)]);
            assert.deepStrictEqual([applyCalled, item.currentUses, results], [1, 0, [undefined, false]]);
        });
    });

    describe('executeItem', () => {

        it('should apply modifiers', async () => {
            let applyCalled = 0;
            let mockModifiers = {
                mod1: {apply: () => { applyCalled++; }}
            };
            let itemData = {...UsableItemsFixtures.healthPotion, manager: manager, modifiers: mockModifiers};
            let item = new Usable(itemData);
            item.target = mockOwner;
            item.removeAfterUse = false;
            await item.executeItem();
            assert.strictEqual(applyCalled, 1);
        });

        it('should fire the executed item once per execution, after the quantity decrease of a used unit', async () => {
            let executedEvents = [];
            let item = new Usable({...UsableItemsFixtures.healthPotion, manager: manager, modifiers: {}, qty: 3});
            await manager.addItem(item);
            manager.listenEvent(
                ItemsEvents.EXECUTED_ITEM,
                (executedItem) => executedEvents.push([executedItem === item, executedItem.qty]),
                'record.executedItem'
            );
            await item.executeItem(true);
            await item.executeItem(false);
            item.removeAfterUse = false;
            await item.executeItem(true);
            assert.deepStrictEqual(executedEvents, [[true, 2], [true, 2], [true, 2]]);
        });

        it('should release the unit reservation, fire the decrease failed event and reject when the quantity decrease throws', async () => {
            let item = new Usable({...UsableItemsFixtures.healthPotion, manager: manager, modifiers: {}, qty: 2});
            await manager.addItem(item);
            let listenerError = TestHelpers.listenFailure(manager, ItemsEvents.MODIFY_ITEM_QTY);
            let firedEvents = TestHelpers.recordEvents(
                manager,
                [ItemsEvents.EXECUTED_ITEM, ItemsEvents.EXECUTED_ITEM_QTY_DECREASE_FAILED]
            );
            await assert.rejects(item.use(mockOwner), listenerError);
            assert.deepStrictEqual(
                [
                    item.qty,
                    item.reservedQtyDecrease,
                    item.currentUses,
                    firedEvents.map(firedEvent => [firedEvent.eventName, firedEvent.args[0] === item, firedEvent.args[1]])
                ],
                [1, 0, 1, [[ItemsEvents.EXECUTED_ITEM_QTY_DECREASE_FAILED, true, listenerError]]]
            );
        });

        it('should log a failed delayed execution and reject nothing from its timer', async () => {
            let item = new Usable({
                ...UsableItemsFixtures.healthPotion,
                manager: manager,
                modifiers: {},
                qty: 2,
                execTimeOut: 1000
            });
            await manager.addItem(item);
            let listenerError = TestHelpers.listenFailure(manager, ItemsEvents.MODIFY_ITEM_QTY);
            let scheduledTimers = [];
            let loggedErrors = [];
            let originals = {setTimeout: global.setTimeout, loggerError: Logger.error};
            global.setTimeout = (timerCallback, delayMs) => scheduledTimers.push({timerCallback, delayMs});
            Logger.error = (...logArgs) => loggedErrors.push(logArgs);
            let runError = false;
            try {
                await item.use(mockOwner);
                await scheduledTimers.find(scheduledTimer => 1000 === scheduledTimer.delayMs).timerCallback();
            } catch(error) {
                runError = error;
            }
            global.setTimeout = originals.setTimeout;
            Logger.error = originals.loggerError;
            assert.strictEqual(runError, false);
            assert.deepStrictEqual(
                [loggedErrors, item.reservedQtyDecrease],
                [[['Delayed execution of item "'+item.getInventoryId()+'" failed.', listenerError]], 0]
            );
        });
    });
});
