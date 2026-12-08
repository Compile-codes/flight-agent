"use client";

import { useEffect, useState } from "react";
import { SignInGate } from "@/components/Account";
import { OfferCard } from "@/components/OfferCard";
import { api, routeLabel, type Trip } from "@/lib/api";

export default function TripsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Saved trips</h1>
      <SignInGate what="your saved trips"><Trips /></SignInGate>
    </div>
  );
}

function Trips() {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => api.trips().then(setTrips).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function remove(id: number) {
    await api.deleteTrip(id);
    load();
  }

  async function track(t: Trip) {
    try {
      await api.track(t.query, t.offer ? Math.floor(t.offer.total_amount * 0.9) : null, 360, t.id);
      setNotice(`Tracking ${t.name}. You will get an alert if the price falls 10% below what you saved.`);
    } catch (e) {
      setNotice(`Couldn't start tracking: ${(e as Error).message}`);
    }
  }

  return (
    <div className="space-y-5">
      {error && <p className="text-sm text-warn">Could not load trips: {error}</p>}
      {notice && <p role="status" className="rounded-xl bg-good-soft px-4 py-2.5 text-sm text-good">{notice}</p>}
      {trips?.length === 0 && <p className="text-sm text-muted">No saved trips yet. Search for flights and pick “Save trip”.</p>}
      {trips?.map((t) => (
        <section key={t.id} className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-medium">{t.name}</h2>
              <p className="num text-sm text-muted">{routeLabel(t.query)}</p>
            </div>
            <div className="flex gap-3 text-sm">
              <button onClick={() => track(t)} className="text-accent hover:underline">Track price</button>
              <button onClick={() => remove(t.id)} className="text-muted hover:text-warn">Delete</button>
            </div>
          </div>
          {t.offer && <OfferCard offer={{ ...t.offer, tags: [] }} adults={t.query.adults} />}
        </section>
      ))}
    </div>
  );
}
