"""LOIS CSV converter finds columns by header name (Points_/LPN_ export) and falls back for old files."""
import os
from conftest import DATA


def test_lois_headers(new_page, tmp_path):
    pg = new_page()
    pg.goto(pg.base + 'csvconverter.html'); pg.wait_for_timeout(800)
    pg.set_input_files('input[type=file]', os.path.join(DATA, 'lois_sample.csv')); pg.wait_for_timeout(800)
    got = pg.evaluate('Object.fromEntries(Object.entries(colMap).map(([k, v]) => [k, headerRow[v]]))')
    assert got == {'pointName': 'Points_PointName', 'lpn': 'Points_LPNName', 'gridN': 'Points_Northing', 'gridE': 'Points_Easting',
                   'gridElev': 'Points_Elevation', 'scaleFactor': 'LPN_ConversionFactor', 'geoLat': 'Points_Latitude',
                   'geoLon': 'Points_Longitude', 'geoHt': 'Points_EllipsoidHeight'}
    assert pg.evaluate('detectInfo.missing') == []
    assert pg.evaluate("lpnData['9999'].rows.length") == 3


def test_old_style_headers(new_page, tmp_path):
    f = tmp_path / 'old.csv'
    f.write_text('Point Name,Desc,LPN,Grid North,Grid East,Grid Elev,a,b,c,d,e,Scale Factor,g,h,i,j,k,l,m,Latitude,Longitude,Ellipsoid Height\n'
                 'CP1,x,1666,14600000.1,2550000.2,4100.2,,,,,,0.99971,,,,,,,,38.9,-118.8,4018.4\n')
    pg = new_page()
    pg.goto(pg.base + 'csvconverter.html'); pg.wait_for_timeout(800)
    pg.set_input_files('input[type=file]', str(f)); pg.wait_for_timeout(800)
    cm = pg.evaluate('colMap')
    assert (cm['pointName'], cm['lpn'], cm['gridN'], cm['scaleFactor'], cm['geoHt']) == (0, 2, 3, 11, 21)
