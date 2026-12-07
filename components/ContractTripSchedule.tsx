"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { WorkbookTrip } from "@/lib/parseUspsContractWorkbook";

type Snapshot = { id: string; contract_number: string; snapshot_date: string; source_file: string; trip_count: number;
  source_miles: number; source_hours: number; scheduled_payment: number; term_days: number | null; created_at: string;
  regular_annual_miles: number | null; regular_annual_hours: number | null; regular_annual_payment: number | null;
  temporary_peak_miles: number | null; temporary_peak_hours: number | null; temporary_peak_payment: number | null;
  peak_effective_from: string | null; peak_effective_to: string | null };
type Stop = { stop_sequence: number; nass_code: string; facility: string; arrival_time: string | null;
  load_unload_minutes: number | null; departure_time: string | null };
type ScheduleTrip = WorkbookTrip & { rate_group?: "regular" | "temporary_peak"; frequency_days?: number;
  stops?: Stop[] };
const number = (value: number, decimals = 1) => Number(value).toLocaleString("en-US", { maximumFractionDigits: decimals });
const money = (value: number) => Number(value).toLocaleString("en-US", { style: "currency", currency: "USD" });

export default function ContractTripSchedule({ contract }: { contract: string }) {
  const [allowed, setAllowed] = useState(false);
  const [versions, setVersions] = useState<Snapshot[]>([]);
  const [selected, setSelected] = useState("");
  const [trips, setTrips] = useState<ScheduleTrip[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      const permission = await supabase.rpc("is_contract_financial_user");
      if (!active || permission.data !== true) return;
      setAllowed(true);
      const result = await supabase.from("usps_contract_trip_snapshots")
        .select("id,contract_number,snapshot_date,source_file,trip_count,source_miles,source_hours,scheduled_payment,term_days,created_at,regular_annual_miles,regular_annual_hours,regular_annual_payment,temporary_peak_miles,temporary_peak_hours,temporary_peak_payment,peak_effective_from,peak_effective_to")
        .eq("contract_number", contract.toUpperCase()).order("snapshot_date", { ascending: false }).order("created_at", { ascending: false }).limit(30);
      if (!active) return;
      if (result.error) setError(result.error.message);
      else {
        const saved = (result.data || []) as Snapshot[];
        setVersions(saved);
        setSelected(saved[0]?.id || "");
      }
    })();
    return () => { active = false; };
  }, [contract]);
  useEffect(() => {
    if (!selected) { setTrips([]); return; }
    let active = true;
    void Promise.all([
      supabase.from("usps_contract_trip_snapshots").select("trips").eq("id", selected).single(),
      supabase.from("contract_trip_stop_details").select("trip_number,stop_sequence,nass_code,facility,arrival_time,load_unload_minutes,departure_time,rate_group").eq("snapshot_id", selected).order("trip_number").order("stop_sequence"),
    ]).then(([tripResult, stopResult]) => {
      if (!active) return;
      if (tripResult.error) setError(tripResult.error.message);
      else if (stopResult.error) setError(stopResult.error.message);
      else {
        const stopMap = new Map<string, Stop[]>();
        for (const row of stopResult.data || []) {
          const item = row as Stop & { trip_number: string };
          stopMap.set(item.trip_number, [...(stopMap.get(item.trip_number) || []), item]);
        }
        setTrips(((tripResult.data?.trips || []) as ScheduleTrip[]).map((trip) => ({ ...trip, stops: stopMap.get(trip.trip_number) || trip.stops || [] })));
      }
    });
    return () => { active = false; };
  }, [selected]);
  if (!allowed) return null;
  const current = versions.find((item) => item.id === selected);
  return <section id="contract-schedule" className="panel contract-trip-panel no-print">
    <div className="panel-heading"><div><p className="eyebrow">Restricted financial data</p><h2>USPS trip schedule and rates</h2><span>Trips active when the workbook was reviewed. Earlier snapshots remain available.</span></div></div>
    {error && <p className="alert alert-error">{error}</p>}
    {!versions.length && !error && <p className="contract-trip-empty">No reviewed USPS trip workbook is saved for this contract yet. <Link href="/fuel">Import the workbook on Fuel Reports →</Link></p>}
    {current && <>
      <div className="contract-trip-version"><label>Reviewed version<select value={selected} onChange={(event) => setSelected(event.target.value)}>{versions.map((item) => <option key={item.id} value={item.id}>{item.snapshot_date} · {item.source_file}</option>)}</select></label><span>{current.trip_count} trips · {current.term_days ? `${current.term_days}-day term` : "Annual schedule"}</span></div>
      <div className="contract-trip-summary">
        <div><span>{current.temporary_peak_payment ? "Regular annual miles" : current.term_days ? "Term miles" : "Scheduled annual miles"}</span><strong>{number(current.regular_annual_miles ?? current.source_miles)}</strong></div>
        <div><span>{current.temporary_peak_payment ? "Regular annual hours" : current.term_days ? "Term hours" : "Scheduled annual hours"}</span><strong>{number(current.regular_annual_hours ?? current.source_hours, 2)}</strong></div>
        <div><span>{current.temporary_peak_payment ? "Regular annual payment" : current.term_days ? "Term trip payment" : "Scheduled annual trip payment"}</span><strong>{money(current.regular_annual_payment ?? current.scheduled_payment)}</strong></div>
        {current.temporary_peak_payment != null && <div><span>Temporary peak · {current.peak_effective_from}–{current.peak_effective_to}</span><strong>{money(current.temporary_peak_payment)}</strong></div>}
      </div>
      <p className="contract-trip-note">Regular annual payment excludes temporary peak work. The peak amount covers the listed Dec 2–22 trips once; it is not added to recurring annual revenue. USPS schedule projection only; not actual revenue received or contract profit.</p>
      <details className="contract-trip-details"><summary>Show {trips.length} trips and their stops</summary><div className="table-scroll"><table className="data-table"><thead><tr><th>Trip</th><th>Rate group</th><th>Frequency</th><th>Equipment</th><th>Runs</th><th>Miles/trip</th><th>Hours/trip</th><th>Trip payment</th><th>Schedule miles</th><th>Schedule payment</th><th>Effective</th><th>Expires</th><th>Stop sequence</th></tr></thead><tbody>{trips.map((trip) => <tr key={trip.trip_number}><td><strong>{trip.trip_number}</strong></td><td>{trip.rate_group === "temporary_peak" ? "Temporary peak" : "Regular"}</td><td>{trip.frequency_code || trip.frequency_description || "—"}</td><td>{trip.equipment_type || "—"}</td><td>{number(trip.annual_trip_count, 0)}</td><td>{number(trip.per_trip_miles)}</td><td>{number(trip.per_trip_hours, 2)}</td><td>{money(trip.unit_cost)}</td><td>{number(trip.annual_miles)}</td><td>{money(trip.scheduled_trip_payment)}</td><td>{trip.effective_start}</td><td>{trip.expiration_date}</td><td>{trip.stops?.length ? <details><summary>{trip.stops.length} stops</summary><ol style={{margin:"8px 0",paddingLeft:22}}>{trip.stops.map((stop) => <li key={stop.stop_sequence}><strong>{stop.nass_code}</strong> {stop.facility} · {stop.arrival_time?.slice(0,8) || "—"} arrival · {stop.load_unload_minutes ?? "—"} min · {stop.departure_time?.slice(0,8) || "—"} depart</li>)}</ol></details> : "—"}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>;
}
