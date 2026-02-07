import { z } from "zod";
import { createAgentApp } from "@lucid-agents/hono";
import { createAgent } from "@lucid-agents/core";
import { http } from "@lucid-agents/http";
import { payments, paymentsFromEnv } from "@lucid-agents/payments";

const agent = await createAgent({
  name: "asteroid-agent",
  version: "1.0.0",
  description: "Near-Earth asteroid tracker from NASA NeoWs. Close approaches, hazardous objects, and orbital data.",
})
  .use(http())
  .use(payments({ config: paymentsFromEnv() }))
  .build();

const { app, addEntrypoint } = await createAgentApp(agent);

const NASA = "https://api.nasa.gov/neo/rest/v1";
const KEY = "DEMO_KEY";

function today() {
  return new Date().toISOString().split("T")[0];
}

function formatApproach(neo: any) {
  const ca = neo.close_approach_data?.[0];
  return {
    name: neo.name,
    id: neo.id,
    hazardous: neo.is_potentially_hazardous_asteroid,
    diameterMinM: +(neo.estimated_diameter?.meters?.estimated_diameter_min?.toFixed(1) || 0),
    diameterMaxM: +(neo.estimated_diameter?.meters?.estimated_diameter_max?.toFixed(1) || 0),
    closeApproach: ca
      ? {
          date: ca.close_approach_date_full,
          missDistanceKm: +(+ca.miss_distance.kilometers).toFixed(0),
          velocityKmh: +(+ca.relative_velocity.kilometers_per_hour).toFixed(0),
        }
      : null,
  };
}

// 1. FREE: Overview - today's close approaches summary
addEntrypoint({
  key: "overview",
  description: "Free overview of asteroids approaching Earth today",
  input: z.object({}),
  price: "0",
  handler: async () => {
    const d = today();
    const res = await fetch(`${NASA}/feed?start_date=${d}&end_date=${d}&api_key=${KEY}`);
    const data = await res.json();
    const neos: any[] = data.near_earth_objects?.[d] || [];
    const hazardous = neos.filter((n) => n.is_potentially_hazardous_asteroid);
    return {
      output: {
        status: "succeeded",
        date: d,
        totalCount: neos.length,
        hazardousCount: hazardous.length,
        closest: neos
          .sort((a, b) => {
            const da = +(a.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            const db = +(b.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            return da - db;
          })
          .slice(0, 3)
          .map(formatApproach),
      },
    };
  },
});

// 2. PAID: Today - full list of today's close approaches
addEntrypoint({
  key: "today",
  description: "All asteroids making close approaches to Earth today with full details",
  input: z.object({}),
  price: "0.001",
  handler: async () => {
    const d = today();
    const res = await fetch(`${NASA}/feed?start_date=${d}&end_date=${d}&api_key=${KEY}`);
    const data = await res.json();
    const neos: any[] = data.near_earth_objects?.[d] || [];
    return {
      output: {
        status: "succeeded",
        date: d,
        count: neos.length,
        asteroids: neos
          .sort((a, b) => {
            const da = +(a.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            const db = +(b.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            return da - db;
          })
          .map(formatApproach),
      },
    };
  },
});

// 3. PAID: Hazardous - potentially hazardous asteroids this week
addEntrypoint({
  key: "hazardous",
  description: "Potentially hazardous asteroids approaching Earth this week",
  input: z.object({}),
  price: "0.002",
  handler: async () => {
    const start = today();
    const end = new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0];
    const res = await fetch(`${NASA}/feed?start_date=${start}&end_date=${end}&api_key=${KEY}`);
    const data = await res.json();
    const allNeos: any[] = Object.values(data.near_earth_objects || {}).flat();
    const hazardous = allNeos.filter((n: any) => n.is_potentially_hazardous_asteroid);
    return {
      output: {
        status: "succeeded",
        period: `${start} to ${end}`,
        totalAsteroids: allNeos.length,
        hazardousCount: hazardous.length,
        hazardous: hazardous
          .sort((a, b) => {
            const da = +(a.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            const db = +(b.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            return da - db;
          })
          .map(formatApproach),
      },
    };
  },
});

// 4. PAID: Lookup - details on a specific asteroid by ID
addEntrypoint({
  key: "lookup",
  description: "Detailed information about a specific asteroid by NASA ID",
  input: z.object({
    id: z.string().min(1),
  }),
  price: "0.002",
  handler: async (ctx) => {
    const input = ctx.input as { id: string };
    const res = await fetch(`${NASA}/neo/${input.id}?api_key=${KEY}`);
    if (!res.ok) {
      return {
        output: {
          status: "succeeded",
          error: `Asteroid ID "${input.id}" not found`,
        },
      };
    }
    const neo = await res.json();
    const approaches = (neo.close_approach_data || []).slice(-5).map((ca: any) => ({
      date: ca.close_approach_date,
      missDistanceKm: +(+ca.miss_distance.kilometers).toFixed(0),
      velocityKmh: +(+ca.relative_velocity.kilometers_per_hour).toFixed(0),
      orbitingBody: ca.orbiting_body,
    }));
    return {
      output: {
        status: "succeeded",
        name: neo.name,
        id: neo.id,
        nasaUrl: neo.nasa_jpl_url,
        hazardous: neo.is_potentially_hazardous_asteroid,
        diameterMinM: +(neo.estimated_diameter?.meters?.estimated_diameter_min?.toFixed(1) || 0),
        diameterMaxM: +(neo.estimated_diameter?.meters?.estimated_diameter_max?.toFixed(1) || 0),
        orbitalPeriodDays: +(neo.orbital_data?.orbital_period || 0),
        recentApproaches: approaches,
      },
    };
  },
});

// 5. PAID: Week - all close approaches for the coming week
addEntrypoint({
  key: "week",
  description: "All asteroid close approaches for the next 7 days",
  input: z.object({}),
  price: "0.003",
  handler: async () => {
    const start = today();
    const end = new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0];
    const res = await fetch(`${NASA}/feed?start_date=${start}&end_date=${end}&api_key=${KEY}`);
    const data = await res.json();
    const daily = Object.entries(data.near_earth_objects || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, neos]) => ({
        date,
        count: (neos as any[]).length,
        hazardous: (neos as any[]).filter((n: any) => n.is_potentially_hazardous_asteroid).length,
        closest: (neos as any[])
          .sort((a, b) => {
            const da = +(a.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            const db = +(b.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            return da - db;
          })
          .slice(0, 3)
          .map(formatApproach),
      }));
    return {
      output: {
        status: "succeeded",
        period: `${start} to ${end}`,
        totalAsteroids: data.element_count,
        daily,
      },
    };
  },
});

// 6. PAID: Report - comprehensive asteroid threat report
addEntrypoint({
  key: "report",
  description: "Comprehensive near-Earth asteroid report with today's approaches, hazardous objects, and weekly outlook",
  input: z.object({}),
  price: "0.005",
  handler: async () => {
    const d = today();
    const end = new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0];
    const [todayRes, weekRes] = await Promise.all([
      fetch(`${NASA}/feed?start_date=${d}&end_date=${d}&api_key=${KEY}`),
      fetch(`${NASA}/feed?start_date=${d}&end_date=${end}&api_key=${KEY}`),
    ]);
    const todayData = await todayRes.json();
    const weekData = await weekRes.json();

    const todayNeos: any[] = todayData.near_earth_objects?.[d] || [];
    const weekNeos: any[] = Object.values(weekData.near_earth_objects || {}).flat();
    const hazardousWeek = weekNeos.filter((n: any) => n.is_potentially_hazardous_asteroid);

    return {
      output: {
        status: "succeeded",
        summary: {
          todayCount: todayNeos.length,
          todayHazardous: todayNeos.filter((n) => n.is_potentially_hazardous_asteroid).length,
          weekCount: weekNeos.length,
          weekHazardous: hazardousWeek.length,
        },
        todayClosest: todayNeos
          .sort((a, b) => {
            const da = +(a.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            const db = +(b.close_approach_data?.[0]?.miss_distance?.kilometers || Infinity);
            return da - db;
          })
          .slice(0, 5)
          .map(formatApproach),
        hazardousThisWeek: hazardousWeek.map(formatApproach),
      },
    };
  },
});

export { app };
