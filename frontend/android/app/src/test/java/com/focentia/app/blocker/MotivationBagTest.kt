package com.focentia.app.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import java.util.Random

class MotivationBagTest {

    @Test
    fun fullCycleVisitsEveryIndexOnceBeforeRepeating() {
        val store = InMemoryBagStateStore()
        val bag = MotivationBag(store, Random(42L))
        val poolSize = 60

        val firstCycle = (0 until poolSize).map { bag.nextIndex(poolSize) }
        assertEquals(poolSize, firstCycle.toSet().size)
        assertEquals((0 until poolSize).toSet(), firstCycle.toSet())
    }

    @Test
    fun reshuffleNeverRepeatsLastShownItemAcrossBoundary() {
        val store = InMemoryBagStateStore()
        val bag = MotivationBag(store, Random(12345L))
        val poolSize = 10

        var prevLast = -1
        for (cycle in 0 until 100) {
            val items = (0 until poolSize).map { bag.nextIndex(poolSize) }
            assertEquals("Cycle $cycle must contain all unique indices", poolSize, items.toSet().size)
            if (prevLast != -1) {
                assertNotEquals(
                    "First index of cycle $cycle must not equal last index of previous cycle",
                    prevLast,
                    items.first()
                )
            }
            prevLast = items.last()
        }
    }

    @Test
    fun statePersistsAcrossNewBagInstancesSharingStore() {
        val store = InMemoryBagStateStore()
        val poolSize = 12

        val seen = mutableListOf<Int>()
        for (i in 0 until poolSize) {
            val freshBagInstance = MotivationBag(store, Random(99L + i))
            seen.add(freshBagInstance.nextIndex(poolSize))
        }
        assertEquals(poolSize, seen.toSet().size)
    }

    @Test
    fun handlesEdgePoolSizesSafely() {
        val store = InMemoryBagStateStore()
        val bag = MotivationBag(store, Random(1L))

        assertEquals(-1, bag.nextIndex(0))
        assertEquals(0, bag.nextIndex(1))
        assertEquals(0, bag.nextIndex(1))
        assertEquals("", bag.nextLine(emptyList()))
        assertEquals("only", bag.nextLine(listOf("only")))
    }
}
