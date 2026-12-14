import type { Edge, Node } from "reactflow";
import { createCircuitGraph } from "../circuit/CircuitGraph";
import { NetlistBuilder, type Netlist } from "../circuit/NetlistBuilder";

export type LedDiagnosticCode =
  | "LED_REVERSED_POLARITY"
  | "LED_MISSING_RESISTOR"
  | "LED_OPEN_CIRCUIT";

  export type LedCircuitDiagnostic = {
  id: string;
  code: LedDiagnosticCode;
  severity: "error" | "warning";
  message: string;
  suggestion: string;
  componentIds: string[];
  wireIds: string[];
  documentationPath: string;
};

type PinLike = {
  id?: string;
  label?: string;
  type?: string;
  voltage?: { nominal?: number };
};

type ResistorLink = {
  componentId: string;
  from: string;
  to: string;
};

type RailSet = { fiveVolt: Set<string>; ground: Set<string>; arduinoIds: Set<string> };

const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase();

function getComponentType(node: Node): string {
  return normalize(node.data?.componentType ?? node.type);
}

function getPins(node: Node): PinLike[] {
  return Array.isArray(node.data?.pins) ? node.data.pins as PinLike[] : [];
}

function getRailSets(nodes: Node[], netlist: Netlist): RailSet {
  const fiveVolt = new Set<string>();
  const ground = new Set<string>();
  const arduinoIds = new Set<string>();

  for (const node of nodes) {
    const type = getComponentType(node);
    if (type !== "arduino" && type !== "arduino-uno") continue;
    arduinoIds.add(node.id);

    for (const pin of getPins(node)) {
      const pinId = normalize(pin.id);
      const label = normalize(pin.label);
      const netId = netlist.pinToNet.get(`${node.id}:${pin.id ?? ""}`);
      if (!netId) continue;

      const nominal = Number(pin.voltage?.nominal);
      if ((pinId === "5v" || label === "5v") && nominal === 5) {
        fiveVolt.add(netId);
      }
      if (
        normalize(pin.type) === "ground" ||
        pinId.startsWith("gnd") ||
        label === "gnd"
      ) {
        ground.add(netId);
      }
    }
  }

  return { fiveVolt, ground, arduinoIds };
}
function findResistorLinks(netlist: Netlist): ResistorLink[] {
  return netlist.components
    .filter((component: any) => component.type === "resistor")
    .map((component: any) => ({
      componentId: component.id,
      from: component.terminals.pin1 ?? "",
      to: component.terminals.pin2 ?? "",
    }))
    .filter((link: any) => Boolean(link.from && link.to && link.from !== link.to));
}
function findResistorPath(
  startNets: Set<string>,
  targetNets: Set<string>,
  links: ResistorLink[],
): { found: boolean; resistorIds: string[]; netIds: Set<string> } {
  const adjacency = new Map<string, Array<{ netId: string; resistorId: string }>>();
  for (const link of links) {
    const from = adjacency.get(link.from) ?? [];
    from.push({ netId: link.to, resistorId: link.componentId });
    adjacency.set(link.from, from);
    const to = adjacency.get(link.to) ?? [];
    to.push({ netId: link.from, resistorId: link.componentId });
    adjacency.set(link.to, to);
  }
  const queue: Array<{ netId: string; resistorIds: string[]; netIds: Set<string> }> =
    [...startNets].map((netId) => ({ netId, resistorIds: [], netIds: new Set([netId]) }));
  const visited = new Set(startNets);

  while (queue.length) {
    const current = queue.shift()!;
    if (targetNets.has(current.netId)) {
      return { found: true, resistorIds: current.resistorIds, netIds: current.netIds };
    }
    for (const next of adjacency.get(current.netId) ?? []) {
      if (visited.has(next.netId)) continue;
      visited.add(next.netId);
      queue.push({
        netId: next.netId,
        resistorIds: [...current.resistorIds, next.resistorId],
        netIds: new Set([...current.netIds, next.netId]),
      });
    }
  }

  return { found: false, resistorIds: [], netIds: new Set(startNets) };
}
function getWireIdsForNets(netlist: Netlist, netIds: Set<string>): string[] {
  const ids: string[] = [];
  for (const [wireId, netId] of netlist.wireToNet) {
    if (netIds.has(netId)) ids.push(wireId);
  }
  return ids;
}

/**
 * Detects only LED circuits that are explicitly tied to an Arduino Uno 5V/GND
 * rail. Floating LEDs are ignored so an unfinished canvas is not flooded with
 * diagnostics. Resistors are treated as two-terminal series links; wires and
 * breadboard rails are already represented as merged nets by NetlistBuilder.
 */
export function diagnoseLedCircuits(nodes: Node[], edges: Edge[]): LedCircuitDiagnostic[] {
  const graph = createCircuitGraph(nodes, edges);
  const netlist = new NetlistBuilder().build(graph);
  const rails = getRailSets(nodes, netlist);
  if (!rails.arduinoIds.size || !rails.fiveVolt.size || !rails.ground.size) return [];

  const resistorLinks = findResistorLinks(netlist);
  const diagnostics: LedCircuitDiagnostic[] = [];
for (const component of netlist.components) {
    if (!component.type.includes("led")) continue;
    const anodeNet = component.terminals.anode;
    const cathodeNet = component.terminals.cathode;
    if (!anodeNet && !cathodeNet) continue;

    if (!anodeNet || !cathodeNet) {
      const connectedNet = anodeNet ?? cathodeNet;
      const touchesSupply = connectedNet
        ? findResistorPath(rails.fiveVolt, new Set([connectedNet]), resistorLinks).found ||
          findResistorPath(new Set([connectedNet]), rails.ground, resistorLinks).found
        : false;
      if (touchesSupply) {
        diagnostics.push({
          id: `${component.id}:LED_OPEN_CIRCUIT`,
          code: "LED_OPEN_CIRCUIT",
          severity: "error",
          message: "The LED circuit is incomplete: one LED terminal is not connected.",
          suggestion: "Connect both Anode and Cathode, then complete the return path to Arduino GND.",
          componentIds: [component.id, ...rails.arduinoIds],
          wireIds: getWireIdsForNets(netlist, new Set([connectedNet!])),
          documentationPath: "/docs/doc/diodes/led",
        });
      }
      continue;
    }
    const forwardPositive = findResistorPath(rails.fiveVolt, new Set([anodeNet]), resistorLinks);
    const forwardGround = findResistorPath(new Set([cathodeNet]), rails.ground, resistorLinks);
    const reversePositive = findResistorPath(rails.fiveVolt, new Set([cathodeNet]), resistorLinks);
    const reverseGround = findResistorPath(new Set([anodeNet]), rails.ground, resistorLinks);

    const forwardComplete = forwardPositive.found && forwardGround.found;
    const reverseComplete = reversePositive.found && reverseGround.found;

    let code: LedDiagnosticCode | null = null;
    let message = "";
    let suggestion = "";
    let resistorIds: string[] = [];
    let affectedNets = new Set<string>();

    if (reverseComplete) {
      code = "LED_REVERSED_POLARITY";
      message = "LED polarity is reversed: the Cathode is connected toward 5V and the Anode toward GND.";
      suggestion = "Reconnect the LED so Anode (+) faces the 5V side and Cathode (-) faces the GND side.";
      resistorIds = [...reversePositive.resistorIds, ...reverseGround.resistorIds];
      affectedNets = new Set([...reversePositive.netIds, ...reverseGround.netIds]);
    } else if (forwardComplete) {
      resistorIds = [...forwardPositive.resistorIds, ...forwardGround.resistorIds];
      affectedNets = new Set([...forwardPositive.netIds, ...forwardGround.netIds]);
      if (resistorIds.length === 0) {
        code = "LED_MISSING_RESISTOR";
        message = "The LED is connected across Arduino 5V and GND without a current-limiting resistor.";
        suggestion = "Add a suitable current-limiting resistor in series with the LED.";
      }
      } else {
      const anodeOnSupplySide = findResistorPath(rails.fiveVolt, new Set([anodeNet]), resistorLinks).found ||
        findResistorPath(new Set([anodeNet]), rails.ground, resistorLinks).found;
      const cathodeOnSupplySide = findResistorPath(rails.fiveVolt, new Set([cathodeNet]), resistorLinks).found ||
        findResistorPath(new Set([cathodeNet]), rails.ground, resistorLinks).found;
      if (anodeOnSupplySide || cathodeOnSupplySide) {
        code = "LED_OPEN_CIRCUIT";
        message = "The LED circuit is incomplete: a complete path between Arduino 5V and GND could not be found.";
        suggestion = "Check both LED terminals and make sure the circuit returns to GND. Add a series resistor where required.";
        affectedNets = new Set([anodeNet, cathodeNet]);
      }
    }

    if (!code) continue;

    diagnostics.push({
      id: `${component.id}:${code}`,
      code,
      severity: "error",
      message,
      suggestion,
      componentIds: [component.id, ...new Set(resistorIds), ...rails.arduinoIds],
      wireIds: getWireIdsForNets(netlist, affectedNets),
      documentationPath: "/docs/doc/diodes/led",
    });
  }
  
  return diagnostics;
}
