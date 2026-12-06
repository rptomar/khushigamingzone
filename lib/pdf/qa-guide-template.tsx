import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";

const styles = StyleSheet.create({
  page: {
    paddingTop: 34,
    paddingBottom: 42,
    paddingHorizontal: 34,
    backgroundColor: "#FFFFFF",
    color: "#1E293B",
    fontFamily: "Helvetica",
    fontSize: 9,
    lineHeight: 1.4,
  },
  coverHeader: {
    backgroundColor: "#0F172A",
    borderRadius: 8,
    padding: 18,
    marginBottom: 14,
    borderLeftWidth: 5,
    borderLeftColor: "#7C3AED",
  },
  coverBadge: {
    color: "#22D3EE",
    fontSize: 8,
    fontWeight: "bold",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  coverTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 4,
  },
  coverSubtitle: {
    color: "#CBD5E1",
    fontSize: 9,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#334155",
  },
  metaText: {
    color: "#94A3B8",
    fontSize: 8,
  },
  sectionHeader: {
    backgroundColor: "#F1F5F9",
    borderLeftWidth: 4,
    borderLeftColor: "#7C3AED",
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginTop: 10,
    marginBottom: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "bold",
    color: "#0F172A",
  },
  sectionTag: {
    fontSize: 7.5,
    color: "#6D28D9",
    fontWeight: "bold",
    textTransform: "uppercase",
  },
  subHeading: {
    fontSize: 9.5,
    fontWeight: "bold",
    color: "#334155",
    marginTop: 6,
    marginBottom: 3,
  },
  table: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    marginBottom: 8,
  },
  tableRowHeader: {
    flexDirection: "row",
    backgroundColor: "#1E293B",
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  tableRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingVertical: 4.5,
    paddingHorizontal: 6,
  },
  tableRowAlt: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    paddingVertical: 4.5,
    paddingHorizontal: 6,
  },
  th: {
    color: "#FFFFFF",
    fontSize: 7.5,
    fontWeight: "bold",
  },
  td: {
    fontSize: 8,
    color: "#1E293B",
    paddingRight: 4,
  },
  tdMono: {
    fontSize: 7.5,
    fontFamily: "Courier",
    color: "#4338CA",
    paddingRight: 4,
  },
  tcCard: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 5,
    padding: 7,
    marginBottom: 6,
    backgroundColor: "#FAFAFA",
  },
  tcTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 3,
  },
  tcId: {
    fontSize: 8.5,
    fontWeight: "bold",
    color: "#6D28D9",
  },
  tcStatusBox: {
    fontSize: 7.5,
    fontFamily: "Courier",
    color: "#475569",
  },
  stepLine: {
    fontSize: 8,
    color: "#334155",
    marginBottom: 1.5,
    paddingLeft: 4,
  },
  expectedLine: {
    fontSize: 8,
    color: "#065F46",
    backgroundColor: "#ECFDF5",
    paddingVertical: 2.5,
    paddingHorizontal: 5,
    borderRadius: 3,
    marginTop: 3,
  },
  warnBox: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#F59E0B",
    borderRadius: 4,
    padding: 7,
    marginBottom: 7,
  },
  warnTitle: {
    fontSize: 8.5,
    fontWeight: "bold",
    color: "#B45309",
    marginBottom: 2,
  },
  warnText: {
    fontSize: 8,
    color: "#78350F",
  },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 34,
    right: 34,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#64748B",
  },
});

interface TestCase {
  id: string;
  title: string;
  steps: string[];
  expected: string;
}

function TestCaseBlock({ tc }: { tc: TestCase }) {
  return (
    <View style={styles.tcCard} wrap={false}>
      <View style={styles.tcTop}>
        <Text style={styles.tcId}>
          {tc.id}: {tc.title}
        </Text>
        <Text style={styles.tcStatusBox}>[ ] PASS   [ ] FAIL</Text>
      </View>
      {tc.steps.map((s, idx) => (
        <Text key={idx} style={styles.stepLine}>
          {idx + 1}. {s}
        </Text>
      ))}
      <Text style={styles.expectedLine}>Expected: {tc.expected}</Text>
    </View>
  );
}

export function QaTestingGuideDocument() {
  return (
    <Document
      title="Ps07 Gaming Arena - End-to-End QA Testing Guide"
      author="Ps07 Gaming Arena Engineering"
    >
      {/* PAGE 1: OVERVIEW, CREDENTIALS & SAMPLE DATA */}
      <Page size="A4" style={styles.page}>
        <View style={styles.coverHeader}>
          <Text style={styles.coverBadge}>QA &amp; UAT Execution Playbook</Text>
          <Text style={styles.coverTitle}>Ps07 Gaming Arena OS — End-to-End Testing Guide</Text>
          <Text style={styles.coverSubtitle}>
            Complete panel-by-panel user flow verification across Table Kiosk, Customer Home Portal, Reception Desk, Owner Suite, and SaaS Super Admin HQ.
          </Text>
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>Stack: Next.js 15 + Neon Postgres + Drizzle ORM</Text>
            <Text style={styles.metaText}>Timezone: Asia/Kolkata (IST)</Text>
            <Text style={styles.metaText}>Edition: Production Readiness QA</Text>
          </View>
        </View>

        <View style={styles.warnBox}>
          <Text style={styles.warnTitle}>Multi-Panel Testing &amp; Browser Session Isolation Rule</Text>
          <Text style={styles.warnText}>
            Staff/Admin panels (/reception, /owner, /platform) share one httpOnly cookie (kgz_session). To run Reception + Owner simultaneously on the same device without switching accounts, open Reception in an Incognito/Private window or a second browser profile, OR sign in as Platform Super Admin (who has access to all staff panels). Customer Portal (/customer) and Table Kiosks (/kiosk/...) are independent of staff cookies and never mix data.
          </Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>1. Test Credentials &amp; Seeded Sample Data</Text>
          <Text style={styles.sectionTag}>Reference Sheet</Text>
        </View>

        <Text style={styles.subHeading}>1A. Staff &amp; Admin Accounts (/login)</Text>
        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={[styles.th, { width: "24%" }]}>Role</Text>
            <Text style={[styles.th, { width: "33%" }]}>Email</Text>
            <Text style={[styles.th, { width: "16%" }]}>Password</Text>
            <Text style={[styles.th, { width: "27%" }]}>Default Panel &amp; Access</Text>
          </View>
          {[
            ["Platform Super Admin", "superadmin@ps07gaming.com", "admin123", "/platform (+ /owner, /reception)"],
            ["Business Owner", "owner@ps07gaming.com", "owner123", "/owner (+ /reception)"],
            ["Shift Manager", "manager@ps07gaming.com", "manager123", "/owner (+ /reception)"],
            ["Receptionist", "reception@ps07gaming.com", "reception123", "/reception ONLY (RBAC locked)"],
          ].map((row, idx) => (
            <View key={row[0]} style={idx % 2 === 1 ? styles.tableRowAlt : styles.tableRow}>
              <Text style={[styles.td, { width: "24%", fontWeight: "bold" }]}>{row[0]}</Text>
              <Text style={[styles.tdMono, { width: "33%" }]}>{row[1]}</Text>
              <Text style={[styles.tdMono, { width: "16%" }]}>{row[2]}</Text>
              <Text style={[styles.td, { width: "27%" }]}>{row[3]}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.subHeading}>1B. VIP Unique IDs &amp; Customer Test Numbers</Text>
        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={[styles.th, { width: "22%" }]}>VIP Unique ID</Text>
            <Text style={[styles.th, { width: "22%" }]}>Customer Name</Text>
            <Text style={[styles.th, { width: "18%" }]}>Mobile No.</Text>
            <Text style={[styles.th, { width: "38%" }]}>Pass / Testing Purpose</Text>
          </View>
          {[
            ["PS07-VIP-1001", "Aarav Sharma", "9820012345", "VIP Gold Snooker Pass (30h) — Primary VIP & Portal test"],
            ["PS07-VIP-1002", "Vikrant Malhotra", "9899445566", "8-Ball Pool Master Pass (20h) — Expiring Soon badge check"],
            ["PS07-VIP-1003", "Neha Kapoor", "9717889900", "PS5 Lounge Gamer Pass (15h) — Cross-station VIP test"],
            ["(No VIP Pass)", "Rohan Verma", "9811234567", "Standard Pay-Per-Play Hourly / Home Booking test"],
            ["(No VIP Pass)", "Kabir Singhania", "9958112233", "Fresh Walk-in / Wallet Top-up test"],
          ].map((row, idx) => (
            <View key={row[2]} style={idx % 2 === 1 ? styles.tableRowAlt : styles.tableRow}>
              <Text style={[styles.tdMono, { width: "22%", fontWeight: "bold" }]}>{row[0]}</Text>
              <Text style={[styles.td, { width: "22%" }]}>{row[1]}</Text>
              <Text style={[styles.tdMono, { width: "18%" }]}>{row[2]}</Text>
              <Text style={[styles.td, { width: "38%" }]}>{row[3]}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.subHeading}>1C. Table Kiosk URLs (/kiosk/[deviceToken])</Text>
        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={[styles.th, { width: "36%" }]}>Table / Console</Text>
            <Text style={[styles.th, { width: "36%" }]}>Kiosk Route</Text>
            <Text style={[styles.th, { width: "28%" }]}>Hourly Rate</Text>
          </View>
          {[
            ["Snooker Table 1 (Championship)", "/kiosk/kiosk-snooker-1", "Rs 300 / hr"],
            ["Snooker Table 2 (Standard)", "/kiosk/kiosk-snooker-2", "Rs 300 / hr"],
            ["English Pool 1-2 & American Pool 3", "/kiosk/kiosk-pool-1 .. -3", "Rs 200 / hr"],
            ["PS5 Pro Lounge 1 & 2", "/kiosk/kiosk-ps5-1 .. -2", "Rs 150 / hr"],
            ["Table Tennis Olympic 1", "/kiosk/kiosk-tt-1", "Rs 120 / hr"],
          ].map((row, idx) => (
            <View key={row[1]} style={idx % 2 === 1 ? styles.tableRowAlt : styles.tableRow}>
              <Text style={[styles.td, { width: "36%" }]}>{row[0]}</Text>
              <Text style={[styles.tdMono, { width: "36%" }]}>{row[1]}</Text>
              <Text style={[styles.td, { width: "28%" }]}>{row[2]}</Text>
            </View>
          ))}
        </View>

        <View style={styles.footer} fixed>
          <Text>Ps07 Gaming Arena OS — End-to-End QA Testing Guide</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>

      {/* PAGE 2: LANDING, LOGIN & KIOSK FLOW */}
      <Page size="A4" style={styles.page}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>2. Public Landing (/) &amp; Login Security (/login)</Text>
          <Text style={styles.sectionTag}>Entry &amp; RBAC</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-1.1",
            title: "Home Page Navigation & Interactive Hero",
            steps: [
              "Open '/' in a clean browser tab.",
              "Verify hero headline ('The Automated Gaming OS That Turns ...') cycles rotating phrases cleanly.",
              "Verify navigation CTAs open '/customer' (Customer Portal), '/login' (Staff / VIP Login), '/owner' (Owner Dashboard), and '/kiosk/kiosk-snooker-1'.",
            ],
            expected: "All links resolve with HTTP 200 and zero console/UI errors.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-1.2",
            title: "Staff Login, VIP Unique ID Login Tab & RBAC Guards",
            steps: [
              "Open '/login' -> switch to 'VIP Unique ID / Customer' tab -> enter 'PS07-VIP-1001' -> submit.",
              "Return to '/login' -> switch to 'Staff / Owner Login' -> log in as Receptionist (reception@ps07gaming.com / reception123).",
              "Manually enter '/owner' and '/platform' in the URL bar while logged in as Receptionist.",
            ],
            expected: "VIP tab routes directly to '/customer?vipCode=PS07-VIP-1001'. Receptionist is automatically redirected back to '/reception' when attempting '/owner' or '/platform'.",
          }}
        />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>3. Table Kiosk Panel (/kiosk/kiosk-snooker-1)</Text>
          <Text style={styles.sectionTag}>No-OTP &amp; VIP Lock</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-2.1",
            title: "No-OTP Instant Hourly Game Start",
            steps: [
              "Open '/kiosk/kiosk-snooker-1' and tap 'Tap to Start Playing'.",
              "On 'Mobile Number' tab, tap 10 digits: 9811234567 -> press 'Continue Instant ->'.",
              "Verify NO OTP screen appears. Select 'Standard Pay-Per-Play' and press 'Start Game Now'.",
            ],
            expected: "Stopwatch ring starts immediately and displays live running charge per minute.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-2.2",
            title: "VIP Unique ID Anti-Misuse Protection (Security Check)",
            steps: [
              "On a vacant Kiosk (e.g. '/kiosk/kiosk-pool-1'), choose 'Mobile Number' and enter Aarav's phone 9820012345.",
              "On Plan Selection, try selecting 'VIP Membership Pass'.",
              "Tap 'Enter VIP Unique ID instead', switch to 'VIP Unique ID' tab, enter 'PS07-VIP-1001' -> 'Unlock VIP Pass ->'.",
            ],
            expected: "Phone-only login LOCKS the VIP Pass ('VIP ID Required') so someone knowing a friend's phone number cannot spend their VIP hours. Entering 'PS07-VIP-1001' unlocks Aarav's VIP pass.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-2.3",
            title: "10-Minute Break Limit & Break-Over Alert",
            steps: [
              "During an active Kiosk session, tap 'Break (10m Max)'.",
              "Verify break banner counts down from 10:00 and play timer pauses.",
              "Keep paused past 10 minutes (or verify on long break).",
            ],
            expected: "After 600s, Kiosk plays alert chime, flashes 'YOUR BREAK TIME IS OVER!', resumes active billing, and raises a 'break_overtime' alert visible on Reception & Owner panels.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-2.4",
            title: "End Session -> Dual-Panel UPI QR -> Invoice PDF Reset",
            steps: [
              "Tap 'End Session' -> 'Yes, End Session' on Kiosk.",
              "Wait on 'Stop Requested' screen until Reception clicks 'Confirm Stop & Generate QR'.",
              "Verify Kiosk shows Final Bill (Subtotal + 18% GST), scannable UPI QR Code, and '30:00' countdown.",
              "Open 'View Invoice PDF' and confirm payment via Reception OR 'Simulate Instant UPI Payment (Dev Demo)'.",
            ],
            expected: "Confetti 'Payment Successful!' screen appears with Receipt PDF link; screen auto-resets to Idle after 8 seconds.",
          }}
        />

        <View style={styles.footer} fixed>
          <Text>Ps07 Gaming Arena OS — End-to-End QA Testing Guide</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>

      {/* PAGE 3: CUSTOMER HOME PORTAL & RECEPTION DESK */}
      <Page size="A4" style={styles.page}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>4. Independent Customer Home Portal (/customer)</Text>
          <Text style={styles.sectionTag}>Booking &amp; VIP Recharge</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-3.1",
            title: "Profile Lookup & VIP Unique ID Privacy Masking",
            steps: [
              "Open '/customer'. Select 'Mobile Number' tab -> enter 9820012345 -> Load.",
              "Inspect the gold VIP card in Customer Summary strip.",
              "Select 'VIP Unique ID' tab -> enter 'PS07-VIP-1001' -> Load.",
            ],
            expected: "Phone lookup masks the VIP ID ('PS07-****1001') to prevent leaking private IDs. VIP ID login unlocks full VIP code, copy button, wallet balance, bookings, and receipts.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-3.2",
            title: "Book Table From Home with 25% Advance UPI Payment",
            steps: [
              "On 'Book Table From Home (Advance Pay)' tab, pick an available table (e.g., Snooker Table 2).",
              "Choose a future Arrival Date/Time + 60 mins duration + mobile 9811234567 -> 'Pay Advance & Lock Slot'.",
              "Verify 25% advance amount & UPI QR code -> click 'Simulate Instant UPI Payment Success (Demo)'.",
              "Attempt a second booking overlapping the exact same table and time slot.",
            ],
            expected: "Booking receives BK-XXXXX ('confirmed') under 'My Bookings & Invoices'. Overlapping slot is rejected (409 conflict). Confirmed booking appears in Reception Check-In queue.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-3.3",
            title: "Online VIP Pass Purchase, Recharge & Wallet Top-Up",
            steps: [
              "On 'VIP Pass Recharge & Wallet' tab (logged in with PS07-VIP-1001), click a Recharge pack -> complete mock UPI QR payment.",
              "Click 'Load' with a new mobile number (e.g. 9876500111) -> click 'Buy New VIP Pass' -> confirm payment.",
              "Test Prepaid Wallet Top-Up (Rs 500) -> Pay via UPI -> confirm.",
            ],
            expected: "PS07-VIP-1001 remaining hours increment. New purchase generates a unique PS07-VIP-XXXX ID. Wallet balance updates immediately.",
          }}
        />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>5. Reception Desk Console (/reception)</Text>
          <Text style={styles.sectionTag}>Live Ops &amp; Settlement</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-4.1",
            title: "Live Stop Alert Chime & Dynamic UPI QR on Reception",
            steps: [
              "Log in as Reception (reception@ps07gaming.com / reception123) on '/reception'. Keep 'Chime On'.",
              "Press 'End Session' on a Kiosk tab -> confirm Reception plays chime and shows amber alert bar.",
              "Click 'Confirm Stop & Generate QR' -> table turns 'awaiting_payment' showing '30:00' countdown.",
              "Click the green 'UPI QR' button on that table card.",
            ],
            expected: "Reception modal displays total incl. 18% GST AND scannable dynamic UPI QR code (matching Kiosk). Recording UPI or Cash (reason required for Cash) resets table to Available.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-4.2",
            title: "Check-In Advance-Paid Home Booking & Manual Walk-In",
            steps: [
              "In the cyan 'Advance-Paid Home Bookings Ready for Check-In' strip on '/reception', click 'Check In' on your confirmed booking from TC-3.2.",
              "On another vacant table, click 'Start Walk-in', enter mobile + mandatory reason ('Customer phone dead') -> Start.",
            ],
            expected: "Checked-in booking starts table timer immediately with advance paid noted. Manual Walk-in flags audit log & logs info alert for Owner.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-4.3",
            title: "30-Minute Payment Overdue & 10-Minute Break Overtime Alerts",
            steps: [
              "Verify 'Payment Deadline (30m)' countdown displays on awaiting_payment cards and 'Break (10m Max)' on paused cards.",
              "Check '/reception' and '/owner/alerts' once an unpaid invoice crosses 30 mins (or break crosses 10 mins).",
            ],
            expected: "Reception flashes red CRITICAL PAYMENT OVERDUE banner, and Owner Dashboard (/owner/alerts) creates 'unpaid_overdue_30m' critical alert.",
          }}
        />

        <View style={styles.footer} fixed>
          <Text>Ps07 Gaming Arena OS — End-to-End QA Testing Guide</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>

      {/* PAGE 4: OWNER SUITE, SUPER ADMIN & SIGN-OFF */}
      <Page size="A4" style={styles.page}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>6. Owner Control Center Suite (/owner/*)</Text>
          <Text style={styles.sectionTag}>Analytics &amp; Anti-Theft</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-5.1",
            title: "Executive Dashboard (/owner) & Live Table Drawer",
            steps: [
              "Log in as Owner (owner@ps07gaming.com / owner123) on '/owner'.",
              "Verify Today's Revenue, Occupancy %, Hours Played, 7-Day Revenue Chart, and Cash vs UPI Pie Chart.",
              "Click any table card in Live Floor Occupancy to inspect its side drawer session details.",
            ],
            expected: "All charts and KPIs update dynamically from settled Neon Postgres transactions.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-5.2",
            title: "Anti-Theft Alerts (/owner/alerts) & VIP Memberships (/owner/memberships)",
            steps: [
              "Open '/owner/alerts'. Inspect break_overtime, unpaid_overdue_30m, or manual_start_spike alerts; click 'Resolve & Mark Clean'.",
              "Click 'Simulate Unmetered Power Event' to verify hardware anomaly detection.",
              "Open '/owner/memberships' -> '+ Issue New VIP Pass' for 9810778899 -> copy generated PS07-VIP-XXXX ID.",
            ],
            expected: "Resolved alerts move to History with audit entry. Newly issued VIP Unique ID immediately works on Kiosk & Customer Portal.",
          }}
        />

        <TestCaseBlock
          tc={{
            id: "TC-5.3",
            title: "Sessions (/owner/sessions), Customers (/owner/customers), Reconciliation & Settings",
            steps: [
              "Open '/owner/sessions': search/filter sessions, click 'Export CSV', download any GST Invoice PDF.",
              "Open '/owner/customers': search player -> 'Top Up Wallet' -> confirm wallet increments.",
              "Open '/owner/reconciliation': enter physical currency denominations -> compare variance -> 'Lock Audit'.",
              "Open '/owner/settings': update UPI VPA/GSTIN, add a test table, view Pairing QR, toggle Maintenance mode on a table and verify Kiosk blocks starts.",
            ],
            expected: "CSV downloads cleanly, cash variance matches expected cash, and maintenance mode disables Kiosk 'Tap to Start Playing'.",
          }}
        />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>7. Super Admin &amp; SaaS Reseller HQ (/platform)</Text>
          <Text style={styles.sectionTag}>Multi-Tenant SaaS</Text>
        </View>

        <TestCaseBlock
          tc={{
            id: "TC-6.1",
            title: "Tenant Fleet Monitoring, Suspend/Activate & Onboarding",
            steps: [
              "Log in as Super Admin (superadmin@ps07gaming.com / admin123) -> opens '/platform'.",
              "Verify MRR, ARR, and onboarded lounges list (Ps07 Gaming Arena, Velocity Cue Sports Club, Apex, CyberZone, Royal Billiards).",
              "Click 'Inspect' on a tenant, test 'Suspend'/'Activate' on a secondary lounge, and onboard a new demo gaming lounge.",
            ],
            expected: "MRR/ARR metrics match active subscriptions; newly onboarded tenant persists across refreshes in Neon Postgres.",
          }}
        />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>8. QA Tester Final Sign-Off</Text>
          <Text style={styles.sectionTag}>Approval</Text>
        </View>

        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={[styles.th, { width: "28%" }]}>Tester Name</Text>
            <Text style={[styles.th, { width: "24%" }]}>Test Date</Text>
            <Text style={[styles.th, { width: "28%" }]}>Tested URL / Environment</Text>
            <Text style={[styles.th, { width: "20%" }]}>Final Verdict</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={[styles.td, { width: "28%", height: 28 }]}></Text>
            <Text style={[styles.td, { width: "24%" }]}></Text>
            <Text style={[styles.td, { width: "28%" }]}></Text>
            <Text style={[styles.tdMono, { width: "20%" }]}>[ ] APPROVED{"\n"}[ ] BLOCKED</Text>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>Ps07 Gaming Arena OS — End-to-End QA Testing Guide</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
