// Mini-Router via URLSearchParams. Kein react-router noetig: die Views haben
// keine geschachtelten Routen, jede traegt ihre eigene Top-Nav.
//
//   ?view=overview                                (Default)
//   ?view=submission&uid=<task>/<id>
//   ?view=correction&uid=<task>/<id>
//   ?view=additive&uid=<task>/<id>
//   ?view=meta&uid=<task>/<id>
//   ?view=export                                  (globale Page, kein uid)
//
// navigate(view, params) updated die URL und triggert ein State-Update.
// Overview-Item-Klick ruft navigate("submission", { uid }) auf; die jeweiligen
// "Aktuelle …"-Buttons in den Check-Headern verlinken zwischen den Stages.
import React, { useCallback, useEffect, useState } from "react";
import Overview from "./views/Overview.jsx";
import SubmissionCheck from "./views/SubmissionCheck.jsx";
import CorrectionCheck from "./views/CorrectionCheck.jsx";
import AdditiveCheck from "./views/AdditiveCheck.jsx";
import MetaCheck from "./views/MetaCheck.jsx";
import ExportPage from "./views/ExportPage.jsx";

function parseRoute(search) {
  const sp = new URLSearchParams(search || window.location.search);
  const view = sp.get("view") || "overview";
  const uid = sp.get("uid") || null;
  return { view, uid };
}

function routeToUrl({ view, uid }) {
  if (view === "overview") return window.location.pathname;
  const sp = new URLSearchParams();
  sp.set("view", view);
  if (uid) sp.set("uid", uid);
  return `${window.location.pathname}?${sp.toString()}`;
}

export default function App() {
  const [route, setRoute] = useState(() => parseRoute());

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((view, params = {}) => {
    const next = { view, uid: params.uid || null };
    const url = routeToUrl(next);
    if (url !== window.location.pathname + window.location.search) {
      window.history.pushState({}, "", url);
    }
    setRoute(next);
  }, []);

  // Gleiche URL wie navigate() sie schreibt, aber als String -- fuer echte
  // <a href>-Links, die Mittel-/Ctrl-Klick (neuer Tab) zulassen. parseRoute()
  // liest dieselben ?view=&uid=-Parameter beim Laden wieder ein.
  const hrefFor = useCallback((view, uid = null) => routeToUrl({ view, uid }), []);

  if (route.view === "submission" && route.uid) {
    return (
      <SubmissionCheck
        uid={route.uid}
        onBack={() => navigate("overview")}
        onNavigate={navigate}
      />
    );
  }
  if (route.view === "correction" && route.uid) {
    return (
      <CorrectionCheck
        uid={route.uid}
        onBack={() => navigate("overview")}
        onNavigate={navigate}
      />
    );
  }
  if (route.view === "additive" && route.uid) {
    return (
      <AdditiveCheck
        uid={route.uid}
        onBack={() => navigate("overview")}
        onNavigate={navigate}
      />
    );
  }
  if (route.view === "meta" && route.uid) {
    return (
      <MetaCheck
        uid={route.uid}
        onBack={() => navigate("overview")}
        onNavigate={navigate}
      />
    );
  }
  if (route.view === "export") {
    return <ExportPage onBack={() => navigate("overview")} />;
  }
  return (
    <Overview
      onOpenSubmission={(uid) => navigate("submission", { uid })}
      onOpenCorrection={(uid) => navigate("correction", { uid })}
      onOpenAdditive={(uid) => navigate("additive", { uid })}
      onOpenMeta={(uid) => navigate("meta", { uid })}
      onOpenExport={() => navigate("export")}
      hrefFor={hrefFor}
    />
  );
}
