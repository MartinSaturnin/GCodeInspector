;FLAVOR:Marlin
;TIME:150
;Filament used: 0.100m
;Layer height: 0.20
;Generated with fdm_calib_gen.py (no slicer) - PETG, Bowden extruder
;Test: 00b_E-Steps_Extrude_100mm_PETG_Bowden
; Not a Cura setting: firmware E-steps (M92 E... + M500).
;Estimated time ~2 min, filament ~0.1 m
M104 S240
G28
G1 Z50 F600
M109 S240
M83
M117 Mark filament 120mm above extruder
G4 S20 ; 20 s to mark the filament (120 mm above the extruder inlet)
M117 Extruding 100 mm...
G1 E100 F60 ; 100 mm at 1 mm/s
M400
M117 Measure rest: new = old*100/(120-rest)
M503 ; prints current M92 (E-steps) to the terminal
G4 S30
M104 S0
