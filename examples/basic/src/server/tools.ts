import { defineTool } from "@melony/server"
import { z } from "zod"

// Stand-in for your database. In a real app these queries hit your own
// systems, filtered by the signed-in user, exactly like any other endpoint.
const ORDERS: Record<string, { id: string; item: string; status: string; total: string }[]> = {
  alice: [
    { id: "A-1001", item: "Linen apron", status: "shipped", total: "$48.00" },
    { id: "A-1002", item: "Ceramic mug (set of 2)", status: "processing", total: "$36.00" },
  ],
  bob: [{ id: "B-2001", item: "Walnut cutting board", status: "delivered", total: "$72.00" }],
}

export const listMyOrders = defineTool({
  name: "list_my_orders",
  description: "List the signed-in customer's orders with their status and total.",
  input: z.object({}),
  run: (_input, { user }) => ORDERS[user.id] ?? [],
})

export const getOrder = defineTool({
  name: "get_order",
  description: "Get one of the signed-in customer's orders by its ID, e.g. A-1001.",
  input: z.object({ orderId: z.string().describe("The order ID, e.g. A-1001.") }),
  run: ({ orderId }, { user }) => {
    // The user comes from your auth, never from the model, so a customer can
    // only ever read their own orders, whatever they type.
    const order = ORDERS[user.id]?.find((candidate) => candidate.id === orderId)
    if (!order) throw new Error(`No order ${orderId} on this account.`)
    return order
  },
})

export const tools = [listMyOrders, getOrder]
