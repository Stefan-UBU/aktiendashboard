"""
Aktien-Auswahl der App: alle in Deutschland handelbar (Xetra, Tradegate, gettex u. a.).
Yahoo-Kuerzel. Die Indexmitglieder sind aus dem Gedaechtnis zusammengestellt und nicht aus
einer offiziellen Liste geladen; Indizes aendern sich. Ein Kuerzel, das Yahoo nicht kennt,
wird beim Export uebersprungen und im Protokoll genannt.
"""

GROUPS = {
    "DAX": """ADS.DE AIR.DE ALV.DE BAS.DE BAYN.DE BEI.DE BMW.DE BNR.DE CBK.DE CON.DE DTG.DE DBK.DE DB1.DE
        DHL.DE DTE.DE EOAN.DE FRE.DE FME.DE G1A.DE HNR1.DE HEI.DE HEN3.DE IFX.DE MBG.DE MRK.DE MTX.DE
        MUV2.DE PAH3.DE P911.DE QIA.DE RHM.DE RWE.DE SAP.DE SRT3.DE SIE.DE ENR.DE SHL.DE SY1.DE VNA.DE
        VOW3.DE ZAL.DE""",
    "TecDAX": """AIXA.DE BC8.DE AFX.DE EVT.DE FNTN.DE NEM.DE 1U1.DE UTDI.DE S92.DE TMV.DE JEN.DE DRW3.DE
        NDX1.DE ELG.DE IOS.DE VBK.DE""",
    "Euro Stoxx": """ASML.AS MC.PA OR.PA TTE.PA SAN.PA AIR.PA SU.PA BNP.PA SAF.PA EL.PA CS.PA AI.PA RMS.PA DG.PA
        BN.PA RI.PA KER.PA ITX.MC SAN.MC IBE.MC BBVA.MC ENEL.MI ISP.MI UCG.MI ENI.MI RACE.MI STLAM.MI
        ADYEN.AS INGA.AS PRX.AS AD.AS HEIA.AS PHIA.AS WKL.AS ABI.BR NOKIA.HE NDA-FI.HE""",
    "Nasdaq-100": """AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA COST NFLX AMD PEP ADBE CSCO TMUS INTC QCOM INTU AMGN
        TXN AMAT ISRG BKNG HON CMCSA VRTX ADP PANW GILD SBUX MU ADI LRCX MELI REGN KLAC MDLZ SNPS CDNS
        PYPL CTAS MAR CRWD ORLY CSX MRVL ABNB PDD FTNT WDAY ADSK NXPI ROP PCAR CHTR MNST CPRT PAYX AEP
        KDP ODFL ROST FAST KHC DDOG EA EXC BKR CTSH GEHC VRSK XEL IDXX LULU ON CSGP DXCM ZS TTWO BIIB
        CDW WBD GFS ARM PLTR APP AXON MSTR SHOP DASH LIN TEAM TTD""",
    "Dow Jones": """AXP BA CAT CRM CVX DIS GS HD IBM JNJ JPM KO MCD MMM MRK NKE PG SHW TRV UNH V VZ WMT""",
    "Weitere USA": """ORCL UBER WFC MS MA C BAC LLY PFE ABBV TMO XOM GE UPS DE COIN SPY QQQ""",
}

DEFAULT_PICK = "SAP.DE SIE.DE ALV.DE RHM.DE AAPL MSFT NVDA AMZN TSLA ASML.AS".split()


def universe():
    seen, out, group_of = set(), [], {}
    for g, txt in GROUPS.items():
        for s in txt.split():
            group_of.setdefault(s, g)
            if s not in seen:
                seen.add(s)
                out.append(s)
    return out, group_of


if __name__ == "__main__":
    u, g = universe()
    print(len(u), "Werte")
