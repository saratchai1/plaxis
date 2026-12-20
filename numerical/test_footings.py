"""References are for verification, excluded from the submission image."""
import unittest
import math
import numpy as np
import footings as fe

class Capacity(unittest.TestCase):
    def test_rankine(self):
        actual=fe.analyse('rankine-wall',1,{})
        p=18*5**2/2
        ka=math.tan(math.radians(45-30/2))**2
        np.testing.assert_allclose(actual,[p*ka,p/ka],rtol=.0001)

    def test_prandtl_refinement_and_width(self):
        reference=(2+math.pi)*50
        coarse,fine=[fe.analyse('prandtl-strip-footing',i,{})[0] for i in (1,2)]
        self.assertLess(abs(fine-reference),abs(coarse-reference))
        self.assertLess(abs(fine/reference-1),.03)
        wider,_=fe.limit(2,*fe.STRIPS['prandtl-strip-footing'],extent=18)
        self.assertLess(abs(wider/fine-1),.02)

    def test_surcharge_and_strength_scaling(self):
        a=fe.analyse('prandtl-strip-footing',1,{})[0]
        b=fe.analyse('strip-footing-surcharge-undrained',1,{})[0]
        self.assertAlmostEqual((b-20)/a,30/50,places=5)
